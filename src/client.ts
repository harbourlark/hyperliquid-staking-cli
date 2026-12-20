import { RestClient } from '@siebly/hyperliquid-api';
import { aprToApyPct, findValidator, hypeToWei, isEthAddress, rankValidators } from './math.js';
import type {
  GovernanceVoteRow,
  HistoryRow,
  NetworkOptions,
  RankedValidator,
  RewardEntry,
  StakingActionPreview,
  StatsPeriod,
  ValidatorSortField,
  ValidatorsReport,
  WalletDelegationRow,
  WalletHistoryReport,
  WalletRewardsReport,
  WalletStakingStatus,
  YieldProjection
} from './types.js';

export function createRestClient(options: NetworkOptions = {}): RestClient {
  return new RestClient({
    testnet: Boolean(options.testnet),
    ...(options.privateKey ? { privateKey: options.privateKey } : {})
  });
}

async function fetchHypePriceUsd(client: RestClient): Promise<number> {
  try {
    const mids = await client.getAllMids();
    const raw = mids.HYPE;
    const parsed = raw ? Number.parseFloat(raw) : 0;
    return Number.isFinite(parsed) ? parsed : 0;
  } catch {
    return 0;
  }
}

export async function getValidatorsReport(
  options: NetworkOptions & {
    period?: StatsPeriod;
    sortBy?: ValidatorSortField;
    activeOnly?: boolean;
    limit?: number;
  } = {}
): Promise<ValidatorsReport> {
  const client = createRestClient(options);
  const period = options.period ?? 'month';
  const sortBy = options.sortBy ?? 'stake';
  const activeOnly = options.activeOnly ?? true;

  const [summaries, hypePriceUsd] = await Promise.all([
    client.getValidatorSummaries(),
    fetchHypePriceUsd(client)
  ]);

  const { totalStakedHype, activeCount, jailedCount, ranked } = rankValidators(summaries, hypePriceUsd, {
    period,
    sortBy,
    activeOnly
  });

  const validators = options.limit && options.limit > 0 ? ranked.slice(0, options.limit) : ranked;

  return {
    network: options.testnet ? 'testnet' : 'mainnet',
    hypePriceUsd,
    totalValidators: summaries.length,
    activeValidators: activeCount,
    jailedValidators: jailedCount,
    totalStakedHype,
    totalStakedUsd: totalStakedHype * hypePriceUsd,
    period,
    sortBy,
    validators
  };
}

export async function getValidatorProfile(
  query: string,
  options: NetworkOptions & { period?: StatsPeriod } = {}
): Promise<{ network: 'mainnet' | 'testnet'; hypePriceUsd: number; validator: RankedValidator }> {
  const report = await getValidatorsReport({
    ...options,
    activeOnly: false,
    sortBy: 'stake'
  });
  const validator = findValidator(report.validators, query);
  return {
    network: report.network,
    hypePriceUsd: report.hypePriceUsd,
    validator
  };
}

export async function getWalletStakingStatus(
  wallet: string,
  options: NetworkOptions & { period?: StatsPeriod } = {}
): Promise<WalletStakingStatus> {
  if (!isEthAddress(wallet)) {
    throw new Error(`Invalid wallet address "${wallet}". Expected a 42-character 0x... hex address.`);
  }
  const client = createRestClient(options);
  const period = options.period ?? 'month';

  const [summary, rawDelegations, summaries, hypePriceUsd] = await Promise.all([
    client.getStakingSummary({ user: wallet }),
    client.getStakingDelegations({ user: wallet }),
    client.getValidatorSummaries(),
    fetchHypePriceUsd(client)
  ]);

  const { ranked } = rankValidators(summaries, hypePriceUsd, { period, activeOnly: false });
  const byAddr = new Map(ranked.map((v) => [v.validator.toLowerCase(), v]));

  const delegatedHype = Number.parseFloat(summary.delegated) || 0;
  const undelegatedHype = Number.parseFloat(summary.undelegated) || 0;
  const pendingWithdrawalHype = Number.parseFloat(summary.totalPendingWithdrawal) || 0;
  const totalStakingHype = delegatedHype + undelegatedHype + pendingWithdrawalHype;

  const now = Date.now();
  const delegations: WalletDelegationRow[] = rawDelegations
    .map((d) => {
      const amountHype = Number.parseFloat(d.amount) || 0;
      const val = byAddr.get(d.validator.toLowerCase());
      const aprPct = val?.aprPct ?? 0;
      return {
        validator: d.validator,
        validatorName: val?.name ?? d.validator.slice(0, 10),
        amountHype,
        amountUsd: amountHype * hypePriceUsd,
        sharePct: delegatedHype > 0 ? (amountHype / delegatedHype) * 100 : 0,
        lockedUntilTimestamp: d.lockedUntilTimestamp,
        isLocked: d.lockedUntilTimestamp > now,
        validatorAprPct: aprPct,
        validatorCommissionPct: val?.commissionPct ?? 0,
        estimatedAnnualHype: amountHype * (aprPct / 100)
      };
    })
    .sort((a, b) => b.amountHype - a.amountHype);

  const estimatedAnnualHype = delegations.reduce((acc, d) => acc + d.estimatedAnnualHype, 0);
  const weightedAprPct = delegatedHype > 0 ? (estimatedAnnualHype / delegatedHype) * 100 : 0;

  return {
    network: options.testnet ? 'testnet' : 'mainnet',
    wallet,
    hypePriceUsd,
    delegatedHype,
    delegatedUsd: delegatedHype * hypePriceUsd,
    undelegatedHype,
    undelegatedUsd: undelegatedHype * hypePriceUsd,
    pendingWithdrawalHype,
    pendingWithdrawalUsd: pendingWithdrawalHype * hypePriceUsd,
    nPendingWithdrawals: summary.nPendingWithdrawals,
    totalStakingHype,
    totalStakingUsd: totalStakingHype * hypePriceUsd,
    weightedAprPct,
    estimatedDailyHype: estimatedAnnualHype / 365,
    estimatedAnnualHype,
    estimatedAnnualUsd: estimatedAnnualHype * hypePriceUsd,
    delegations
  };
}

export async function getWalletRewardsReport(
  wallet: string,
  options: NetworkOptions & { limit?: number; days?: number } = {}
): Promise<WalletRewardsReport> {
  if (!isEthAddress(wallet)) {
    throw new Error(`Invalid wallet address "${wallet}". Expected a 42-character 0x... hex address.`);
  }
  const client = createRestClient(options);
  const [rawRewards, hypePriceUsd] = await Promise.all([
    client.getStakingRewards({ user: wallet }),
    fetchHypePriceUsd(client)
  ]);

  const now = Date.now();
  const cutoff = options.days && options.days > 0 ? now - options.days * 86_400_000 : 0;
  const ms7d = now - 7 * 86_400_000;
  const ms30d = now - 30 * 86_400_000;

  const entries: RewardEntry[] = rawRewards
    .filter((r) => r.time >= cutoff)
    .map((r) => {
      const amountHype = Number.parseFloat(r.totalAmount) || 0;
      return {
        time: r.time,
        isoTime: new Date(r.time).toISOString(),
        source: r.source,
        amountHype,
        amountUsd: amountHype * hypePriceUsd
      };
    })
    .sort((a, b) => b.time - a.time);

  let totalHype = 0;
  let delegationHype = 0;
  let commissionHype = 0;
  let last7dHype = 0;
  let last30dHype = 0;

  for (const e of entries) {
    totalHype += e.amountHype;
    if (e.source === 'commission') {
      commissionHype += e.amountHype;
    } else {
      delegationHype += e.amountHype;
    }
    if (e.time >= ms7d) last7dHype += e.amountHype;
    if (e.time >= ms30d) last30dHype += e.amountHype;
  }

  let averageDailyHype = 0;
  if (entries.length >= 2) {
    const spanDays = Math.max(1, (entries[0].time - entries[entries.length - 1].time) / 86_400_000);
    averageDailyHype = totalHype / spanDays;
  } else if (entries.length === 1) {
    averageDailyHype = totalHype;
  }

  const limit = options.limit ?? 15;
  return {
    network: options.testnet ? 'testnet' : 'mainnet',
    wallet,
    hypePriceUsd,
    totalEntries: entries.length,
    totalHype,
    totalUsd: totalHype * hypePriceUsd,
    delegationHype,
    commissionHype,
    last7dHype,
    last30dHype,
    averageDailyHype,
    recent: limit > 0 ? entries.slice(0, limit) : entries
  };
}

export async function getWalletHistoryReport(
  wallet: string,
  options: NetworkOptions & { limit?: number } = {}
): Promise<WalletHistoryReport> {
  if (!isEthAddress(wallet)) {
    throw new Error(`Invalid wallet address "${wallet}". Expected a 42-character 0x... hex address.`);
  }
  const client = createRestClient(options);
  const [rawHistory, summaries] = await Promise.all([
    client.getStakingHistory({ user: wallet }),
    client.getValidatorSummaries()
  ]);

  const nameByAddr = new Map(summaries.map((s) => [s.validator.toLowerCase(), s.name]));

  const rows: HistoryRow[] = rawHistory
    .map((entry): HistoryRow => {
      const isoTime = new Date(entry.time).toISOString();
      if ('cDeposit' in entry.delta) {
        return {
          time: entry.time,
          isoTime,
          action: 'deposit',
          amountHype: Number.parseFloat(entry.delta.cDeposit.amount) || 0,
          hash: entry.hash
        };
      }
      if ('delegate' in entry.delta) {
        const val = entry.delta.delegate.validator;
        return {
          time: entry.time,
          isoTime,
          action: entry.delta.delegate.isUndelegate ? 'undelegate' : 'delegate',
          amountHype: Number.parseFloat(entry.delta.delegate.amount) || 0,
          validator: val,
          validatorName: nameByAddr.get(val.toLowerCase()) ?? val.slice(0, 10),
          hash: entry.hash
        };
      }
      return {
        time: entry.time,
        isoTime,
        action: 'withdrawal',
        amountHype: Number.parseFloat(entry.delta.withdrawal.amount) || 0,
        phase: entry.delta.withdrawal.phase,
        hash: entry.hash
      };
    })
    .sort((a, b) => b.time - a.time);

  const limit = options.limit ?? 20;
  return {
    network: options.testnet ? 'testnet' : 'mainnet',
    wallet,
    totalEntries: rows.length,
    entries: limit > 0 ? rows.slice(0, limit) : rows
  };
}

export async function calculateYieldProjection(
  principalHype: number,
  options: NetworkOptions & { validatorQuery?: string; period?: StatsPeriod } = {}
): Promise<YieldProjection> {
  if (!Number.isFinite(principalHype) || principalHype <= 0) {
    throw new Error(`Principal HYPE amount must be a positive number.`);
  }
  const period = options.period ?? 'month';
  const report = await getValidatorsReport({
    ...options,
    period,
    sortBy: 'apr',
    activeOnly: !options.validatorQuery
  });

  if (report.validators.length === 0) {
    throw new Error('No validators returned by the network.');
  }

  const chosen = options.validatorQuery
    ? findValidator(report.validators, options.validatorQuery)
    : report.validators[0];

  const aprFraction = chosen.aprPct / 100;
  const apyPct = aprToApyPct(aprFraction);
  const annualSimpleHype = principalHype * aprFraction;
  const annualCompoundedHype = principalHype * (apyPct / 100);
  const dailyHype = annualSimpleHype / 365;
  const monthlyHype = annualSimpleHype / 12;

  return {
    network: report.network,
    hypePriceUsd: report.hypePriceUsd,
    principalHype,
    principalUsd: principalHype * report.hypePriceUsd,
    validatorName: chosen.name,
    validator: chosen.validator,
    commissionPct: chosen.commissionPct,
    period,
    aprPct: chosen.aprPct,
    apyPct,
    dailyHype,
    dailyUsd: dailyHype * report.hypePriceUsd,
    monthlyHype,
    monthlyUsd: monthlyHype * report.hypePriceUsd,
    annualSimpleHype,
    annualSimpleUsd: annualSimpleHype * report.hypePriceUsd,
    annualCompoundedHype,
    annualCompoundedUsd: annualCompoundedHype * report.hypePriceUsd
  };
}

export async function getGovernanceVotes(
  options: NetworkOptions = {}
): Promise<{ network: 'mainnet' | 'testnet'; votes: GovernanceVoteRow[] }> {
  const client = createRestClient(options);
  const [rawVotes, summaries] = await Promise.all([
    client.getValidatorL1Votes(),
    client.getValidatorSummaries()
  ]);
  const nameByAddr = new Map(summaries.map((s) => [s.validator.toLowerCase(), s.name]));

  const votes: GovernanceVoteRow[] = rawVotes.map((v) => {
    const actionKey = Object.keys(v.action)[0] ?? 'unknown';
    return {
      expireTime: v.expireTime,
      expireIso: new Date(v.expireTime).toISOString(),
      quorumReached: v.quorumReached,
      voteCount: v.votes.length,
      actionSummary: `${actionKey}: ${JSON.stringify(v.action)}`,
      voters: v.votes.map((addr) => nameByAddr.get(addr.toLowerCase()) ?? addr)
    };
  });

  return {
    network: options.testnet ? 'testnet' : 'mainnet',
    votes
  };
}

export async function executeStakingAction(params: {
  action: 'deposit' | 'withdraw' | 'delegate' | 'undelegate';
  amount: string | number;
  validatorQuery?: string;
  live?: boolean;
  testnet?: boolean;
  privateKey?: string;
}): Promise<StakingActionPreview> {
  const amountWei = hypeToWei(params.amount);
  const amountHype = amountWei / 100_000_000;
  const network = params.testnet ? 'testnet' : 'mainnet';

  let validatorAddr: string | undefined;
  let validatorName: string | undefined;

  if (params.action === 'delegate' || params.action === 'undelegate') {
    if (!params.validatorQuery) {
      throw new Error(`--validator <address-or-name> is required for ${params.action}.`);
    }
    const profile = await getValidatorProfile(params.validatorQuery, { testnet: params.testnet });
    validatorAddr = profile.validator.validator;
    validatorName = profile.validator.name;
  }

  const noteByAction: Record<typeof params.action, string> = {
    deposit: 'Moves HYPE from your spot balance into your staking account (cDeposit).',
    withdraw: 'Moves undelegated HYPE from staking back to spot (cWithdraw, 7-day unstaking queue).',
    delegate: 'Delegates HYPE to the chosen validator (tokenDelegate, 1-day validator lockup).',
    undelegate: 'Undelegates HYPE from the chosen validator back to undelegated staking balance.'
  };

  if (!params.live) {
    return {
      mode: 'dry-run',
      network,
      action: params.action,
      amountHype,
      amountWei,
      validator: validatorAddr,
      validatorName,
      note: `Dry run only. Pass --live with HL_PRIVATE_KEY set to broadcast. ${noteByAction[params.action]}`
    };
  }

  const privateKey = params.privateKey || process.env.HL_PRIVATE_KEY;
  if (!privateKey) {
    throw new Error('HL_PRIVATE_KEY environment variable is required when --live is set.');
  }

  const client = createRestClient({ testnet: params.testnet, privateKey });
  let response: unknown;

  if (params.action === 'deposit') {
    response = await client.depositIntoStaking({ wei: amountWei });
  } else if (params.action === 'withdraw') {
    response = await client.withdrawFromStaking({ wei: amountWei });
  } else {
    response = await client.delegateOrUndelegateStake({
      validator: validatorAddr!,
      wei: amountWei,
      isUndelegate: params.action === 'undelegate'
    });
  }

  return {
    mode: 'live',
    network,
    action: params.action,
    amountHype,
    amountWei,
    validator: validatorAddr,
    validatorName,
    note: noteByAction[params.action],
    response
  };
}
