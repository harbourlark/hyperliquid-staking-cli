import type {
  AuditReport,
  AuditValidatorRow,
  AuditWalletRow,
  ExportFormat,
  FeeDiscountTier,
  RankFilters,
  RankReport,
  RankSortField,
  RankedValidator,
  ScreenedValidator,
  StakingDiscountTierWire,
  StatsPeriod
} from './types.js';
import { isEthAddress } from './math.js';

/** HYPE held by one basis point of the 1,000,000,000 HYPE maximum supply. */
export const HYPE_PER_BPS_OF_MAX_SUPPLY = 100_000;

const TIER_NAMES: Record<string, string> = {
  '0': 'None',
  '5': 'Wood',
  '10': 'Bronze',
  '15': 'Silver',
  '20': 'Gold',
  '30': 'Platinum',
  '40': 'Diamond'
};

export const FALLBACK_STAKING_DISCOUNT_TIERS: StakingDiscountTierWire[] = [
  { bpsOfMaxSupply: '0.0', discount: '0.0' },
  { bpsOfMaxSupply: '0.0001', discount: '0.05' },
  { bpsOfMaxSupply: '0.001', discount: '0.1' },
  { bpsOfMaxSupply: '0.01', discount: '0.15' },
  { bpsOfMaxSupply: '0.1', discount: '0.2' },
  { bpsOfMaxSupply: '1.0', discount: '0.3' },
  { bpsOfMaxSupply: '5.0', discount: '0.4' }
];

export function tierName(discountPct: number): string {
  const key = String(Math.round(discountPct * 100) / 100);
  return TIER_NAMES[key] ?? `${key}% tier`;
}

/** Convert the fee schedule staking tiers into HYPE thresholds (tiers apply above the threshold). */
export function buildFeeDiscountTiers(wire: StakingDiscountTierWire[] | undefined): FeeDiscountTier[] {
  const source = wire && wire.length > 0 ? wire : FALLBACK_STAKING_DISCOUNT_TIERS;
  return source
    .map((t) => {
      const discountPct = (Number.parseFloat(t.discount) || 0) * 100;
      return {
        tier: tierName(discountPct),
        minHypeExclusive: (Number.parseFloat(t.bpsOfMaxSupply) || 0) * HYPE_PER_BPS_OF_MAX_SUPPLY,
        discountPct
      };
    })
    .sort((a, b) => a.minHypeExclusive - b.minHypeExclusive);
}

export interface FeeDiscountPlacement {
  tier: string;
  discountPct: number;
  nextTier: string | null;
  nextTierDiscountPct: number | null;
  hypeToNextTier: number | null;
}

/** Place a staked HYPE amount on the fee discount ladder. A tier applies when staked HYPE is above its threshold. */
export function classifyFeeDiscount(stakedHype: number, tiers: FeeDiscountTier[]): FeeDiscountPlacement {
  const amount = Number.isFinite(stakedHype) && stakedHype > 0 ? stakedHype : 0;
  let current: FeeDiscountTier = tiers[0] ?? { tier: 'None', minHypeExclusive: 0, discountPct: 0 };
  let next: FeeDiscountTier | null = null;
  for (const t of tiers) {
    if (amount > t.minHypeExclusive) {
      current = t;
    } else if (next === null && t.discountPct > current.discountPct) {
      next = t;
    }
  }
  return {
    tier: current.tier,
    discountPct: current.discountPct,
    nextTier: next?.tier ?? null,
    nextTierDiscountPct: next?.discountPct ?? null,
    hypeToNextTier: next ? round(Math.max(0, next.minHypeExclusive - amount) + 1e-8, 8) : null
  };
}

/** Gross APR before validator commission, derived from the reported net APR. */
export function grossAprPct(netAprPct: number, commissionPct: number): number {
  if (!Number.isFinite(netAprPct) || netAprPct <= 0) return 0;
  const c = commissionPct / 100;
  if (c >= 1) return netAprPct;
  return netAprPct / (1 - c);
}

export const RANK_SORT_FIELDS: RankSortField[] = ['net-apr', 'apr', 'commission', 'uptime', 'stake', 'share'];

export function parseRankSort(raw?: string): RankSortField {
  if (!raw) return 'net-apr';
  if ((RANK_SORT_FIELDS as string[]).includes(raw)) return raw as RankSortField;
  throw new Error(`Invalid --sort "${raw}". Use net-apr, apr, commission, uptime, stake, or share.`);
}

function validatePct(value: number | undefined, flag: string): void {
  if (value === undefined) return;
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    throw new Error(`--${flag} must be a percentage between 0 and 100.`);
  }
}

/**
 * Screen and rank validators by commission, uptime, stake share, and net APR.
 * Stake share is measured against all staked HYPE, including jailed and inactive validators.
 */
export function screenValidators(
  validators: RankedValidator[],
  filters: RankFilters = {},
  sortBy: RankSortField = 'net-apr'
): { screened: ScreenedValidator[]; matched: number } {
  validatePct(filters.maxCommissionPct, 'max-commission');
  validatePct(filters.minUptimePct, 'min-uptime');
  validatePct(filters.minSharePct, 'min-share');
  const activeOnly = filters.activeOnly ?? true;
  const eps = 1e-9;

  const kept = validators.filter((v) => {
    if (activeOnly && (!v.isActive || v.isJailed)) return false;
    if (filters.maxCommissionPct !== undefined && v.commissionPct > filters.maxCommissionPct + eps) return false;
    if (filters.minUptimePct !== undefined && v.uptimePct < filters.minUptimePct - eps) return false;
    if (filters.minSharePct !== undefined && v.stakeSharePct < filters.minSharePct - eps) return false;
    return true;
  });

  const screened: ScreenedValidator[] = kept.map((v) => ({
    ...v,
    netAprPct: v.aprPct,
    grossAprPct: grossAprPct(v.aprPct, v.commissionPct),
    netApyPct: v.apyPct
  }));

  screened.sort((a, b) => {
    switch (sortBy) {
      case 'commission':
        return a.commissionPct - b.commissionPct || b.netAprPct - a.netAprPct || b.stakeHype - a.stakeHype;
      case 'uptime':
        return b.uptimePct - a.uptimePct || b.netAprPct - a.netAprPct || b.stakeHype - a.stakeHype;
      case 'stake':
      case 'share':
        return b.stakeHype - a.stakeHype;
      case 'apr':
      case 'net-apr':
      default:
        return b.netAprPct - a.netAprPct || a.commissionPct - b.commissionPct || b.stakeHype - a.stakeHype;
    }
  });

  const matched = screened.length;
  const limited = filters.limit && filters.limit > 0 ? screened.slice(0, filters.limit) : screened;
  limited.forEach((v, idx) => {
    v.rank = idx + 1;
  });
  return { screened: limited, matched };
}

/** Parse a comma or whitespace separated list of 0x addresses, lower-cased and de-duplicated. */
export function parseAddressList(inputs: Array<string | undefined>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of inputs) {
    if (!raw) continue;
    for (const part of raw.split(/[,\s]+/)) {
      const addr = part.trim();
      if (!addr) continue;
      if (!isEthAddress(addr)) {
        throw new Error(`Invalid wallet address "${addr}". Expected a 42-character 0x... hex address.`);
      }
      const key = addr.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(key);
      }
    }
  }
  if (out.length === 0) {
    throw new Error('Usage: hl-stake audit --addresses 0x...,0x... (or hl-stake audit <wallet-0x> [<wallet-0x> ...])');
  }
  return out;
}

export interface AuditWalletInput {
  wallet: string;
  delegatedHype: number;
  undelegatedHype: number;
  pendingWithdrawalHype: number;
  nPendingWithdrawals: number;
  estimatedAnnualHype: number;
  delegations: Array<{ validator: string; validatorName: string; amountHype: number }>;
  fees?: {
    activeDiscountPct: number;
    stakedBpsOfMaxSupply: number;
    stakingLink: { stakingUser?: string; tradingUser?: string; type: string } | null;
  };
  error?: string;
}

function round(n: number, dp: number): number {
  const f = Math.pow(10, dp);
  return Math.round(n * f) / f;
}

/** Combine staking balances, fee discount tiers, and validator concentration across wallets. */
export function aggregateAudit(
  inputs: AuditWalletInput[],
  tiers: FeeDiscountTier[],
  meta: { network: 'mainnet' | 'testnet'; hypePriceUsd: number; period: StatsPeriod }
): AuditReport {
  const wallets: AuditWalletRow[] = [];
  const byValidator = new Map<string, AuditValidatorRow>();
  let totalDelegated = 0;

  for (const input of inputs) {
    const stakedForDiscount = input.delegatedHype + input.undelegatedHype;
    const placement = classifyFeeDiscount(stakedForDiscount, tiers);
    const total = input.delegatedHype + input.undelegatedHype + input.pendingWithdrawalHype;
    totalDelegated += input.delegatedHype;

    const sorted = [...input.delegations].sort((a, b) => b.amountHype - a.amountHype);
    const top = sorted[0];

    for (const d of input.delegations) {
      const key = d.validator.toLowerCase();
      const row = byValidator.get(key) ?? {
        validator: key,
        validatorName: d.validatorName,
        delegatedHype: 0,
        sharePct: 0,
        walletCount: 0
      };
      row.delegatedHype += d.amountHype;
      row.walletCount += 1;
      byValidator.set(key, row);
    }

    wallets.push({
      wallet: input.wallet,
      ok: !input.error,
      error: input.error,
      delegatedHype: input.delegatedHype,
      undelegatedHype: input.undelegatedHype,
      pendingWithdrawalHype: input.pendingWithdrawalHype,
      nPendingWithdrawals: input.nPendingWithdrawals,
      totalStakingHype: total,
      totalStakingUsd: total * meta.hypePriceUsd,
      stakedForDiscountHype: stakedForDiscount,
      estimatedTier: placement.tier,
      estimatedDiscountPct: placement.discountPct,
      nextTier: placement.nextTier,
      hypeToNextTier: placement.hypeToNextTier,
      activeDiscountPct: input.fees ? input.fees.activeDiscountPct : null,
      activeDiscountTier: input.fees ? tierName(input.fees.activeDiscountPct) : null,
      linkedStakingUser: input.fees?.stakingLink?.stakingUser ?? null,
      linkedTradingUser: input.fees?.stakingLink?.tradingUser ?? null,
      weightedAprPct: input.delegatedHype > 0 ? (input.estimatedAnnualHype / input.delegatedHype) * 100 : 0,
      estimatedAnnualHype: input.estimatedAnnualHype,
      validatorCount: input.delegations.length,
      topValidator: top?.validatorName ?? null,
      topValidatorSharePct: top && input.delegatedHype > 0 ? (top.amountHype / input.delegatedHype) * 100 : 0
    });
  }

  const validators = [...byValidator.values()].sort((a, b) => b.delegatedHype - a.delegatedHype);
  for (const v of validators) {
    v.sharePct = totalDelegated > 0 ? (v.delegatedHype / totalDelegated) * 100 : 0;
  }
  const hhi = validators.reduce((acc, v) => acc + Math.pow(v.sharePct / 100, 2), 0);

  const sum = (pick: (w: AuditWalletRow) => number) => wallets.reduce((acc, w) => acc + pick(w), 0);
  const delegated = sum((w) => w.delegatedHype);
  const undelegated = sum((w) => w.undelegatedHype);
  const pending = sum((w) => w.pendingWithdrawalHype);
  const annual = sum((w) => w.estimatedAnnualHype);
  const totalStaking = delegated + undelegated + pending;

  return {
    network: meta.network,
    hypePriceUsd: meta.hypePriceUsd,
    period: meta.period,
    walletCount: wallets.length,
    totals: {
      delegatedHype: delegated,
      undelegatedHype: undelegated,
      pendingWithdrawalHype: pending,
      totalStakingHype: totalStaking,
      totalStakingUsd: totalStaking * meta.hypePriceUsd,
      weightedAprPct: delegated > 0 ? (annual / delegated) * 100 : 0,
      estimatedAnnualHype: annual,
      estimatedAnnualUsd: annual * meta.hypePriceUsd
    },
    wallets,
    validators,
    concentration: {
      validatorCount: validators.length,
      topValidator: validators[0]?.validatorName ?? null,
      topValidatorSharePct: validators[0]?.sharePct ?? 0,
      topThreeSharePct: validators.slice(0, 3).reduce((acc, v) => acc + v.sharePct, 0),
      herfindahlIndex: round(hhi, 4)
    },
    feeDiscountTiers: tiers
  };
}

export const EXPORT_FORMATS: ExportFormat[] = ['csv', 'json', 'jsonl'];

export function resolveExportFormat(outPath: string, explicit?: string): ExportFormat {
  if (explicit !== undefined) {
    const f = explicit.toLowerCase();
    if ((EXPORT_FORMATS as string[]).includes(f)) return f as ExportFormat;
    throw new Error(`Invalid --format "${explicit}". Use csv, json, or jsonl.`);
  }
  const m = /\.([a-zA-Z0-9]+)$/.exec(outPath);
  const ext = m ? m[1].toLowerCase() : '';
  if (ext === 'jsonl' || ext === 'ndjson') return 'jsonl';
  if (ext === 'json') return 'json';
  return 'csv';
}

export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const s = typeof value === 'number' ? String(value) : String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: Array<Record<string, unknown>>, columns: string[]): string {
  const lines = [columns.join(',')];
  for (const row of rows) {
    lines.push(columns.map((c) => csvCell(row[c])).join(','));
  }
  return lines.join('\n') + '\n';
}

export function toJsonl(rows: unknown[]): string {
  return rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length > 0 ? '\n' : '');
}

export const RANK_EXPORT_COLUMNS = [
  'rank',
  'name',
  'validator',
  'status',
  'stake_hype',
  'stake_usd',
  'stake_share_pct',
  'commission_pct',
  'gross_apr_pct',
  'net_apr_pct',
  'net_apy_pct',
  'uptime_pct',
  'period',
  'network'
];

export function rankExportRows(report: RankReport): Array<Record<string, unknown>> {
  return report.validators.map((v) => ({
    rank: v.rank,
    name: v.name,
    validator: v.validator,
    status: v.isJailed ? 'jailed' : v.isActive ? 'active' : 'inactive',
    stake_hype: round(v.stakeHype, 4),
    stake_usd: round(v.stakeUsd, 2),
    stake_share_pct: round(v.stakeSharePct, 4),
    commission_pct: round(v.commissionPct, 4),
    gross_apr_pct: round(v.grossAprPct, 4),
    net_apr_pct: round(v.netAprPct, 4),
    net_apy_pct: round(v.netApyPct, 4),
    uptime_pct: round(v.uptimePct, 4),
    period: report.period,
    network: report.network
  }));
}

export const AUDIT_EXPORT_COLUMNS = [
  'wallet',
  'status',
  'delegated_hype',
  'undelegated_hype',
  'pending_withdrawal_hype',
  'pending_withdrawals',
  'total_staking_hype',
  'total_staking_usd',
  'staked_for_discount_hype',
  'estimated_fee_tier',
  'estimated_fee_discount_pct',
  'active_fee_discount_pct',
  'next_tier',
  'hype_to_next_tier',
  'weighted_apr_pct',
  'estimated_annual_hype',
  'validator_count',
  'top_validator',
  'top_validator_share_pct',
  'linked_staking_user',
  'linked_trading_user'
];

export function auditExportRows(report: AuditReport): Array<Record<string, unknown>> {
  return report.wallets.map((w) => ({
    wallet: w.wallet,
    status: w.ok ? 'ok' : `error: ${w.error ?? ''}`,
    delegated_hype: round(w.delegatedHype, 8),
    undelegated_hype: round(w.undelegatedHype, 8),
    pending_withdrawal_hype: round(w.pendingWithdrawalHype, 8),
    pending_withdrawals: w.nPendingWithdrawals,
    total_staking_hype: round(w.totalStakingHype, 8),
    total_staking_usd: round(w.totalStakingUsd, 2),
    staked_for_discount_hype: round(w.stakedForDiscountHype, 8),
    estimated_fee_tier: w.estimatedTier,
    estimated_fee_discount_pct: round(w.estimatedDiscountPct, 2),
    active_fee_discount_pct: w.activeDiscountPct === null ? '' : round(w.activeDiscountPct, 2),
    next_tier: w.nextTier ?? '',
    hype_to_next_tier: w.hypeToNextTier === null ? '' : round(w.hypeToNextTier, 8),
    weighted_apr_pct: round(w.weightedAprPct, 4),
    estimated_annual_hype: round(w.estimatedAnnualHype, 8),
    validator_count: w.validatorCount,
    top_validator: w.topValidator ?? '',
    top_validator_share_pct: round(w.topValidatorSharePct, 2),
    linked_staking_user: w.linkedStakingUser ?? '',
    linked_trading_user: w.linkedTradingUser ?? ''
  }));
}

export function serialiseExport(
  format: ExportFormat,
  rows: Array<Record<string, unknown>>,
  columns: string[],
  fullReport: unknown
): string {
  if (format === 'csv') return toCsv(rows, columns);
  if (format === 'jsonl') return toJsonl(rows);
  return JSON.stringify(fullReport, null, 2) + '\n';
}
