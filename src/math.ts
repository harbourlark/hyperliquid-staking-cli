import type { ValidatorSummary } from '@siebly/hyperliquid-api';
import type { RankedValidator, StatsPeriod, ValidatorPeriodMetrics, ValidatorSortField } from './types.js';

export const HYPE_DECIMALS = 8;
export const HYPE_WEI_FACTOR = 100_000_000;

export function weiToHype(wei: number): number {
  if (!Number.isFinite(wei)) return 0;
  return wei / HYPE_WEI_FACTOR;
}

/**
 * Convert a decimal HYPE amount (string or number) into integer 1e-8 wei units
 * without binary floating-point drift.
 */
export function hypeToWei(input: string | number): number {
  const raw = typeof input === 'number' ? input.toString() : input.trim();
  if (!/^\d+(\.\d+)?$/.test(raw)) {
    throw new Error(`Invalid HYPE amount "${input}". Expected a positive decimal number.`);
  }
  const [whole, frac = ''] = raw.split('.');
  if (frac.length > HYPE_DECIMALS) {
    throw new Error(`Amount "${input}" exceeds ${HYPE_DECIMALS} decimal places.`);
  }
  const padded = frac.padEnd(HYPE_DECIMALS, '0');
  const weiBig = BigInt(whole) * BigInt(HYPE_WEI_FACTOR) + BigInt(padded);
  if (weiBig <= 0n) {
    throw new Error(`Amount "${input}" must be greater than zero.`);
  }
  if (weiBig > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error(`Amount "${input}" exceeds JavaScript safe integer range for wei.`);
  }
  return Number(weiBig);
}

/**
 * Convert nominal APR (as a fraction, e.g. 0.0217 for 2.17%) to daily-compounded APY %.
 */
export function aprToApyPct(aprFraction: number, periodsPerYear = 365): number {
  if (!Number.isFinite(aprFraction) || aprFraction <= 0) return 0;
  return (Math.pow(1 + aprFraction / periodsPerYear, periodsPerYear) - 1) * 100;
}

export function extractPeriodStats(summary: ValidatorSummary): Record<StatsPeriod, ValidatorPeriodMetrics> {
  const empty: ValidatorPeriodMetrics = { predictedApr: 0, uptimeFraction: 0, nSamples: 0 };
  const result: Record<StatsPeriod, ValidatorPeriodMetrics> = {
    day: { ...empty },
    week: { ...empty },
    month: { ...empty }
  };
  for (const [period, stats] of summary.stats) {
    if (period === 'day' || period === 'week' || period === 'month') {
      result[period] = {
        predictedApr: Number.parseFloat(stats.predictedApr) || 0,
        uptimeFraction: Number.parseFloat(stats.uptimeFraction) || 0,
        nSamples: stats.nSamples
      };
    }
  }
  return result;
}

export function rankValidators(
  summaries: ValidatorSummary[],
  hypePriceUsd: number,
  options: { period?: StatsPeriod; sortBy?: ValidatorSortField; activeOnly?: boolean } = {}
): {
  totalStakedHype: number;
  activeCount: number;
  jailedCount: number;
  ranked: RankedValidator[];
} {
  const period = options.period ?? 'month';
  const sortBy = options.sortBy ?? 'stake';
  const activeOnly = options.activeOnly ?? true;

  let totalStakedHype = 0;
  let activeCount = 0;
  let jailedCount = 0;

  for (const s of summaries) {
    totalStakedHype += weiToHype(s.stake);
    if (s.isActive) activeCount += 1;
    if (s.isJailed) jailedCount += 1;
  }

  const filtered = activeOnly
    ? summaries.filter((s) => s.isActive && !s.isJailed)
    : [...summaries];

  const mapped: RankedValidator[] = filtered.map((s) => {
    const stakeHype = weiToHype(s.stake);
    const stats = extractPeriodStats(s);
    const pStats = stats[period];
    return {
      rank: 0,
      name: s.name || s.validator.slice(0, 10),
      validator: s.validator,
      signer: s.signer,
      description: s.description || '',
      isActive: s.isActive,
      isJailed: s.isJailed,
      unjailableAfter: s.unjailableAfter,
      nRecentBlocks: s.nRecentBlocks,
      stakeWei: s.stake,
      stakeHype,
      stakeUsd: stakeHype * hypePriceUsd,
      stakeSharePct: totalStakedHype > 0 ? (stakeHype / totalStakedHype) * 100 : 0,
      commissionPct: (Number.parseFloat(s.commission) || 0) * 100,
      aprPct: pStats.predictedApr * 100,
      apyPct: aprToApyPct(pStats.predictedApr),
      uptimePct: pStats.uptimeFraction * 100,
      stats
    };
  });

  mapped.sort((a, b) => {
    switch (sortBy) {
      case 'apr':
        return b.aprPct - a.aprPct || b.stakeHype - a.stakeHype;
      case 'commission':
        return a.commissionPct - b.commissionPct || b.aprPct - a.aprPct;
      case 'uptime':
        return b.uptimePct - a.uptimePct || b.stakeHype - a.stakeHype;
      case 'stake':
      default:
        return b.stakeHype - a.stakeHype;
    }
  });

  mapped.forEach((v, idx) => {
    v.rank = idx + 1;
  });

  return { totalStakedHype, activeCount, jailedCount, ranked: mapped };
}

export function findValidator(validators: RankedValidator[], query: string): RankedValidator {
  const q = query.trim().toLowerCase();
  if (!q) {
    throw new Error('Validator address or name is required.');
  }
  const exactAddr = validators.find((v) => v.validator.toLowerCase() === q);
  if (exactAddr) return exactAddr;

  const exactName = validators.find((v) => v.name.toLowerCase() === q);
  if (exactName) return exactName;

  const partial = validators.filter(
    (v) => v.name.toLowerCase().includes(q) || v.validator.toLowerCase().startsWith(q)
  );
  if (partial.length === 1) return partial[0];
  if (partial.length > 1) {
    const names = partial.slice(0, 5).map((v) => `${v.name} (${v.validator.slice(0, 10)})`).join(', ');
    throw new Error(`Ambiguous validator "${query}". Matches: ${names}`);
  }
  throw new Error(`No validator matched "${query}".`);
}

export function isEthAddress(value: string): boolean {
  return /^0x[a-fA-F0-9]{40}$/.test(value.trim());
}
