import type { RestClient } from '@siebly/hyperliquid-api';
import { createRestClient } from './client.js';
import { isEthAddress } from './math.js';
import type { NetworkOptions } from './types.js';

export type StakingReward = Awaited<ReturnType<RestClient['getStakingRewards']>>[number];
export type RewardGrouping = 'day' | 'week' | 'month' | 'wallet' | 'source';

export interface RewardReportOptions extends NetworkOptions {
  groupBy?: RewardGrouping;
  from?: string;
  to?: string;
  source?: string;
  fillGaps?: boolean;
}

export interface RewardGroup {
  group: string;
  entries: number;
  totalHype: number;
  delegationHype: number;
  commissionHype: number;
  valueUsd: number | null;
  cumulativeHype: number;
}

export interface CombinedRewardsReport {
  network: 'mainnet' | 'testnet';
  wallets: Array<{ wallet: string; entries: number; totalHype: number }>;
  groupBy: RewardGrouping;
  from: string | null;
  to: string | null;
  hypePriceUsd: number | null;
  entries: number;
  totalHype: number;
  valueUsd: number | null;
  groups: RewardGroup[];
}

const DAY = 86_400_000;
const SCALE = 100_000_000n;

export function parseRewardGrouping(value = 'month'): RewardGrouping {
  if (value === 'day' || value === 'week' || value === 'month' || value === 'wallet' || value === 'source') {
    return value;
  }
  throw new Error('Use --group-by day, week, month, wallet or source.');
}

export function parseRewardDate(value: string, name: string): number {
  const time = Date.parse(value + 'T00:00:00.000Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(time) ||
      new Date(time).toISOString().slice(0, 10) !== value) {
    throw new Error('--' + name + ' must be a valid UTC date in YYYY-MM-DD format.');
  }
  return time;
}

function units(value: string): bigint {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (!match) throw new Error('Invalid staking reward amount: ' + value);
  const fraction = match[3] ?? '';
  if (fraction.slice(8).replace(/0/g, '') !== '') {
    throw new Error('Staking reward amount has more than 8 decimal places: ' + value);
  }
  const result = BigInt(match[2]) * SCALE + BigInt(fraction.slice(0, 8).padEnd(8, '0'));
  return match[1] ? -result : result;
}

function hype(value: bigint): number {
  return Number(value) / Number(SCALE);
}

function bucket(time: number, grouping: RewardGrouping): string {
  const date = new Date(time);
  if (grouping === 'month') return date.toISOString().slice(0, 7);
  if (grouping === 'week') {
    const offset = (date.getUTCDay() + 6) % 7;
    return new Date(Math.floor(time / DAY) * DAY - offset * DAY).toISOString().slice(0, 10);
  }
  return date.toISOString().slice(0, 10);
}

function range(options: RewardReportOptions) {
  const from = options.from === undefined ? null : parseRewardDate(options.from, 'from');
  const to = options.to === undefined ? null : parseRewardDate(options.to, 'to');
  if (from !== null && to !== null && from > to) {
    throw new Error('--from must not be after --to.');
  }
  return { from, end: to === null ? null : to + DAY };
}

export function aggregateRewards(
  data: Array<{ wallet: string; rewards: StakingReward[] }>,
  options: RewardReportOptions = {},
  hypePriceUsd: number | null = null
): CombinedRewardsReport {
  const grouping = parseRewardGrouping(options.groupBy);
  const { from, end } = range(options);
  const price = hypePriceUsd !== null && Number.isFinite(hypePriceUsd) && hypePriceUsd > 0
    ? hypePriceUsd : null;
  const groups = new Map<string, { entries: number; total: bigint; delegation: bigint; commission: bigint }>();
  const empty = () => ({ entries: 0, total: 0n, delegation: 0n, commission: 0n });
  const wallets: CombinedRewardsReport['wallets'] = [];
  const seen = new Set<string>();
  let total = 0n;
  let entries = 0;

  for (const item of data) {
    const wallet = item.wallet.toLowerCase();
    if (seen.has(wallet)) throw new Error('Duplicate wallet: ' + wallet);
    seen.add(wallet);
    let walletTotal = 0n;
    let walletEntries = 0;
    for (const reward of item.rewards) {
      if (!Number.isFinite(reward.time)) throw new Error('Invalid staking reward timestamp.');
      if ((from !== null && reward.time < from) || (end !== null && reward.time >= end)) continue;
      if (options.source !== undefined && reward.source.toLowerCase() !== options.source.toLowerCase()) continue;
      const amount = units(reward.totalAmount);
      const key = grouping === 'wallet' ? wallet
        : grouping === 'source' ? reward.source
        : bucket(reward.time, grouping);
      let group = groups.get(key);
      if (!group) {
        group = empty();
        groups.set(key, group);
      }
      group.entries += 1;
      group.total += amount;
      if (reward.source === 'commission') group.commission += amount;
      else group.delegation += amount;
      walletTotal += amount;
      walletEntries += 1;
      total += amount;
      entries += 1;
    }
    wallets.push({ wallet, entries: walletEntries, totalHype: hype(walletTotal) });
  }

  const temporal = grouping === 'day' || grouping === 'week' || grouping === 'month';
  if (options.fillGaps && temporal) {
    const keys = [...groups.keys()].sort();
    const start = from ?? (keys.length ? dateOfGroup(keys[0]) : null);
    const finish = end !== null ? end - 1
      : keys.length ? dateOfGroup(keys[keys.length - 1]) : null;
    if (start !== null && finish !== null) {
      let cursor = dateOfGroup(bucket(start, grouping));
      let count = 0;
      while (cursor <= finish) {
        if (++count > 10000) throw new Error('Too many periods. Narrow the date range or choose a larger grouping.');
        const key = bucket(cursor, grouping);
        if (!groups.has(key)) groups.set(key, empty());
        if (grouping === 'month') {
          const d = new Date(cursor);
          cursor = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
        } else {
          cursor += grouping === 'week' ? 7 * DAY : DAY;
        }
      }
    }
  }

  const sorted = [...groups.entries()].sort((a, b) =>
    temporal ? a[0].localeCompare(b[0])
      : a[1].total === b[1].total ? a[0].localeCompare(b[0])
      : a[1].total > b[1].total ? -1 : 1
  );
  let cumulative = 0n;
  const rows = sorted.map(([group, value]) => {
    cumulative += value.total;
    return {
      group,
      entries: value.entries,
      totalHype: hype(value.total),
      delegationHype: hype(value.delegation),
      commissionHype: hype(value.commission),
      valueUsd: price === null ? null : hype(value.total) * price,
      cumulativeHype: hype(cumulative)
    };
  });
  return {
    network: options.testnet ? 'testnet' : 'mainnet',
    wallets,
    groupBy: grouping,
    from: options.from ?? null,
    to: options.to ?? null,
    hypePriceUsd: price,
    entries,
    totalHype: hype(total),
    valueUsd: price === null ? null : hype(total) * price,
    groups: rows
  };
}

function dateOfGroup(key: string): number {
  return Date.parse((key.length === 7 ? key + '-01' : key) + 'T00:00:00.000Z');
}

export async function getCombinedRewardsReport(
  input: string[],
  options: RewardReportOptions = {}
): Promise<CombinedRewardsReport> {
  range(options);
  parseRewardGrouping(options.groupBy);
  const wallets = [...new Set(input.map((wallet) => wallet.trim().toLowerCase()))];
  if (wallets.length === 0) throw new Error('Provide at least one wallet address.');
  if (wallets.length > 50) throw new Error('Provide at most 50 wallet addresses.');
  for (const wallet of wallets) {
    if (!isEthAddress(wallet)) throw new Error('Invalid wallet address: ' + wallet);
  }
  const client = createRestClient(options);
  const pricePromise = client.getAllMids().then((mids) => {
    const price = Number(mids.HYPE);
    return Number.isFinite(price) && price > 0 ? price : null;
  }).catch(() => null);
  const data: Array<{ wallet: string; rewards: StakingReward[] }> = new Array(wallets.length);
  let next = 0;
  async function worker() {
    while (next < wallets.length) {
      const index = next++;
      const wallet = wallets[index];
      try {
        data[index] = { wallet, rewards: await client.getStakingRewards({ user: wallet }) };
      } catch (error) {
        throw new Error('Unable to read staking rewards for ' + wallet + ': ' +
          (error instanceof Error ? error.message : String(error)));
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, wallets.length) }, () => worker()));
  return aggregateRewards(data, options, await pricePromise);
}

export const REWARD_REPORT_COLUMNS = [
  'group', 'entries', 'totalHype', 'delegationHype', 'commissionHype', 'valueUsd', 'cumulativeHype'
];

export function formatCombinedRewards(report: CombinedRewardsReport): string {
  const lines = [
    'Hyperliquid staking rewards (' + report.network + '), ' + report.wallets.length +
      (report.wallets.length === 1 ? ' wallet' : ' wallets') + ', grouped by ' + report.groupBy,
    ''
  ];
  for (const row of report.groups) {
    lines.push(row.group + '  ' + row.totalHype.toFixed(8) + ' HYPE  (' + row.entries +
      (row.entries === 1 ? ' entry' : ' entries') + ')' +
      (row.valueUsd === null ? '' : '  $' + row.valueUsd.toFixed(2)));
  }
  lines.push('', 'Total: ' + report.totalHype.toFixed(8) + ' HYPE across ' + report.entries +
    (report.entries === 1 ? ' entry' : ' entries') +
    (report.valueUsd === null ? '' : ' ($' + report.valueUsd.toFixed(2) + ' at the current HYPE price)'));
  return lines.join('\n');
}
