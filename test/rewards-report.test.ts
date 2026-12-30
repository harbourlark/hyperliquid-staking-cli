import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { aggregateRewards, parseRewardDate, type StakingReward } from '../src/rewards-report.js';

const A = '0x2222222222222222222222222222222222222222';
const B = '0x3333333333333333333333333333333333333333';
function reward(date: string, source: string, totalAmount: string): StakingReward {
  return { time: Date.parse(date), source, totalAmount };
}

test('combined rewards group by month and separate delegation and commission', () => {
  const report = aggregateRewards([
    { wallet: A, rewards: [
      reward('2026-01-01T00:00:00Z', 'delegation', '0.10000001'),
      reward('2026-01-31T23:59:59Z', 'commission', '0.2'),
      reward('2026-03-01T00:00:00Z', 'delegation', '1')
    ] },
    { wallet: B, rewards: [reward('2026-01-02T00:00:00Z', 'delegation', '0.3')] }
  ], { groupBy: 'month', fillGaps: true }, 10);
  assert.deepEqual(report.groups.map((g) => g.group), ['2026-01', '2026-02', '2026-03']);
  assert.equal(report.groups[0].totalHype, 0.60000001);
  assert.equal(report.groups[0].commissionHype, 0.2);
  assert.equal(report.groups[1].entries, 0);
  assert.equal(report.totalHype, 1.60000001);
  assert.equal(report.entries, 4);
});

test('combined rewards filter inclusive UTC dates and reward sources', () => {
  const data = [{ wallet: A, rewards: [
    reward('2026-01-03T23:59:59Z', 'delegation', '1'),
    reward('2026-01-04T00:00:00Z', 'commission', '2'),
    reward('2026-01-04T23:59:59Z', 'delegation', '3'),
    reward('2026-01-05T00:00:00Z', 'delegation', '4')
  ] }];
  const filtered = aggregateRewards(data, { from: '2026-01-04', to: '2026-01-04', source: 'delegation', groupBy: 'day' });
  assert.equal(filtered.totalHype, 3);
  assert.equal(filtered.valueUsd, null);
  const weeks = aggregateRewards(data, { groupBy: 'week' });
  assert.deepEqual(weeks.groups.map((g) => [g.group, g.totalHype]), [['2025-12-29', 6], ['2026-01-05', 4]]);
  const sources = aggregateRewards(data, { groupBy: 'source' });
  assert.deepEqual(sources.groups.map((g) => [g.group, g.totalHype]), [['delegation', 8], ['commission', 2]]);
});

test('combined rewards reject invalid dates and ranges', () => {
  assert.throws(() => parseRewardDate('2026-02-30', 'from'), /valid UTC date/);
  assert.throws(() => aggregateRewards([], { from: '2026-03-01', to: '2026-02-01' }), /must not be after/);
});

test('rewards-report CLI rejects invalid arguments before network calls', () => {
  const result = spawnSync(process.execPath, ['dist/cli.js', 'rewards-report', A, '--unknown'], {
    cwd: new URL('../../', import.meta.url),
    encoding: 'utf8'
  });
  assert.notEqual(result.status, 0);
});
