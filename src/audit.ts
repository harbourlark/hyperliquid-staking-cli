import {
  aggregateAudit,
  buildFeeDiscountTiers,
  parseAddressList,
  screenValidators,
  type AuditWalletInput
} from './screening.js';
import { createRestClient, getWalletStakingStatus } from './client.js';
import { rankValidators } from './math.js';
import type {
  AuditReport,
  NetworkOptions,
  RankFilters,
  RankReport,
  RankSortField,
  StatsPeriod,
  StakingDiscountTierWire
} from './types.js';

async function fetchHypePriceUsd(client: ReturnType<typeof createRestClient>): Promise<number> {
  try {
    const mids = await client.getAllMids();
    const raw = mids.HYPE;
    const parsed = raw ? Number.parseFloat(raw) : 0;
    return Number.isFinite(parsed) ? parsed : 0;
  } catch {
    return 0;
  }
}

/** Screen and rank validators by commission, uptime, stake share, and estimated net APR. */
export async function getValidatorRankReport(
  options: NetworkOptions & {
    period?: StatsPeriod;
    sortBy?: RankSortField;
    filters?: RankFilters;
  } = {}
): Promise<RankReport> {
  const client = createRestClient(options);
  const period = options.period ?? 'month';
  const sortBy = options.sortBy ?? 'net-apr';
  const filters = options.filters ?? {};

  const [summaries, hypePriceUsd] = await Promise.all([
    client.getValidatorSummaries(),
    fetchHypePriceUsd(client)
  ]);

  const { totalStakedHype, activeCount, jailedCount, ranked } = rankValidators(summaries, hypePriceUsd, {
    period,
    sortBy: 'stake',
    activeOnly: false
  });

  const { screened, matched } = screenValidators(ranked, filters, sortBy);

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
    filters: {
      maxCommissionPct: filters.maxCommissionPct ?? null,
      minUptimePct: filters.minUptimePct ?? null,
      minSharePct: filters.minSharePct ?? null,
      activeOnly: filters.activeOnly ?? true
    },
    matchedValidators: matched,
    validators: screened
  };
}

/** Audit staking balances, fee discount tiers, and validator concentration across one or more wallets. */
export async function auditStakingWallets(
  addresses: string[],
  options: NetworkOptions & { period?: StatsPeriod } = {}
): Promise<AuditReport> {
  const wallets = parseAddressList(addresses);
  const client = createRestClient(options);
  const period = options.period ?? 'month';
  const hypePriceUsd = await fetchHypePriceUsd(client);

  let tierWire: StakingDiscountTierWire[] | undefined;
  const inputs: AuditWalletInput[] = [];

  for (const wallet of wallets) {
    try {
      const [status, fees] = await Promise.all([
        getWalletStakingStatus(wallet, { testnet: options.testnet, period }),
        client.getUserFees({ user: wallet }).catch(() => undefined)
      ]);
      if (!tierWire && fees?.feeSchedule?.stakingDiscountTiers) {
        tierWire = fees.feeSchedule.stakingDiscountTiers;
      }
      inputs.push({
        wallet,
        delegatedHype: status.delegatedHype,
        undelegatedHype: status.undelegatedHype,
        pendingWithdrawalHype: status.pendingWithdrawalHype,
        nPendingWithdrawals: status.nPendingWithdrawals,
        estimatedAnnualHype: status.estimatedAnnualHype,
        delegations: status.delegations.map((d) => ({
          validator: d.validator,
          validatorName: d.validatorName,
          amountHype: d.amountHype
        })),
        fees: fees
          ? {
              activeDiscountPct: (Number.parseFloat(fees.activeStakingDiscount?.discount ?? '0') || 0) * 100,
              stakedBpsOfMaxSupply: Number.parseFloat(fees.activeStakingDiscount?.bpsOfMaxSupply ?? '0') || 0,
              stakingLink: fees.stakingLink
            }
          : undefined
      });
    } catch (err) {
      inputs.push({
        wallet,
        delegatedHype: 0,
        undelegatedHype: 0,
        pendingWithdrawalHype: 0,
        nPendingWithdrawals: 0,
        estimatedAnnualHype: 0,
        delegations: [],
        error: err instanceof Error ? err.message : String(err)
      });
    }
  }

  return aggregateAudit(inputs, buildFeeDiscountTiers(tierWire), {
    network: options.testnet ? 'testnet' : 'mainnet',
    hypePriceUsd,
    period
  });
}
