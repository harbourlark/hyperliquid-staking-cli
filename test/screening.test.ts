import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import type { ValidatorSummary } from '@siebly/hyperliquid-api';
import { rankValidators } from '../src/math.js';
import {
  AUDIT_EXPORT_COLUMNS,
  RANK_EXPORT_COLUMNS,
  aggregateAudit,
  auditExportRows,
  buildFeeDiscountTiers,
  classifyFeeDiscount,
  csvCell,
  grossAprPct,
  parseAddressList,
  parseRankSort,
  rankExportRows,
  resolveExportFormat,
  screenValidators,
  serialiseExport,
  tierName,
  toCsv,
  toJsonl,
  type AuditWalletInput
} from '../src/screening.js';
import { formatAuditReport, formatRankReport } from '../src/screening-format.js';
import type { RankReport } from '../src/types.js';

function mock(name: string, addr: string, stakeHype: number, commission: string, uptime: string, apr: string, active = true, jailed = false): ValidatorSummary {
  return {
    validator: addr,
    signer: addr,
    name,
    description: '',
    nRecentBlocks: 100,
    stake: stakeHype * 100_000_000,
    isJailed: jailed,
    unjailableAfter: null,
    isActive: active,
    commission,
    stats: [
      ['day', { uptimeFraction: uptime, predictedApr: apr, nSamples: 1440 }],
      ['week', { uptimeFraction: uptime, predictedApr: apr, nSamples: 10080 }],
      ['month', { uptimeFraction: uptime, predictedApr: apr, nSamples: 43200 }]
    ]
  };
}

const VALIDATORS: ValidatorSummary[] = [
  mock('Alpha, "Big"', '0x1111111111111111111111111111111111111111', 5_000_000, '0.03', '0.9995', '0.021736'),
  mock('Beta', '0x2222222222222222222222222222222222222222', 2_000_000, '0.01', '0.9999', '0.02219'),
  mock('Gamma', '0x4444444444444444444444444444444444444444', 1_000_000, '0.05', '0.98', '0.021293'),
  mock('Delta', '0x5555555555555555555555555555555555555555', 500_000, '0', '1.0', '0.022414'),
  mock('Jailed', '0x3333333333333333333333333333333333333333', 1_500_000, '0.02', '0', '0', false, true)
];

const ALL = rankValidators(VALIDATORS, 50, { activeOnly: false, sortBy: 'stake' }).ranked;

test('grossAprPct recovers the gross rate from net APR and commission', () => {
  assert.ok(Math.abs(grossAprPct(2.1736, 3) - 2.2408) < 0.0001);
  assert.equal(grossAprPct(2.2414, 0), 2.2414);
  assert.equal(grossAprPct(0, 5), 0);
  assert.equal(grossAprPct(1.5, 100), 1.5);
});

test('screenValidators defaults to active, unjailed validators sorted by net APR', () => {
  const { screened, matched } = screenValidators(ALL);
  assert.equal(matched, 4);
  assert.equal(screened.length, 4);
  assert.equal(screened[0].name, 'Delta');
  assert.equal(screened[1].name, 'Beta');
  assert.deepEqual(screened.map((v) => v.rank), [1, 2, 3, 4]);
  assert.ok(screened.every((v) => v.isActive && !v.isJailed));
});

test('screenValidators filters by commission, uptime, and stake share', () => {
  const byComm = screenValidators(ALL, { maxCommissionPct: 1 });
  assert.deepEqual(byComm.screened.map((v) => v.name).sort(), ['Beta', 'Delta']);

  const byUptime = screenValidators(ALL, { minUptimePct: 99.9 });
  assert.deepEqual(byUptime.screened.map((v) => v.name).sort(), ['Alpha, "Big"', 'Beta', 'Delta']);

  const byShare = screenValidators(ALL, { minSharePct: 10 }); // Gamma holds exactly 10% of all staked HYPE
  assert.deepEqual(byShare.screened.map((v) => v.name).sort(), ['Alpha, "Big"', 'Beta', 'Gamma']);

  const combined = screenValidators(ALL, { maxCommissionPct: 3, minUptimePct: 99.9, minSharePct: 15 });
  assert.deepEqual(combined.screened.map((v) => v.name), ['Beta', 'Alpha, "Big"']);
});

test('screenValidators includes jailed validators with --all and sorts by each field', () => {
  const all = screenValidators(ALL, { activeOnly: false }, 'stake');
  assert.equal(all.matched, 5);
  assert.equal(all.screened[0].name, 'Alpha, "Big"');
  assert.ok(all.screened.some((v) => v.isJailed));

  const byCommission = screenValidators(ALL, {}, 'commission');
  assert.equal(byCommission.screened[0].name, 'Delta');
  assert.equal(byCommission.screened[byCommission.screened.length - 1].name, 'Gamma');

  const byUptime = screenValidators(ALL, { activeOnly: false }, 'uptime');
  assert.equal(byUptime.screened[0].name, 'Delta');

  const limited = screenValidators(ALL, { limit: 2 });
  assert.equal(limited.screened.length, 2);
  assert.equal(limited.matched, 4);
});

test('screenValidators computes stake share against all staked HYPE and net APR fields', () => {
  const { screened } = screenValidators(ALL, {}, 'stake');
  const alpha = screened[0];
  assert.equal(alpha.name, 'Alpha, "Big"');
  assert.ok(Math.abs(alpha.stakeSharePct - 50) < 1e-9);
  assert.ok(Math.abs(alpha.netAprPct - 2.1736) < 1e-9);
  assert.ok(Math.abs(alpha.grossAprPct - 2.2408) < 0.0005);
  assert.equal(alpha.netApyPct, alpha.apyPct);
  const beta = screened.find((v) => v.name === 'Beta')!;
  assert.ok(Math.abs(beta.stakeSharePct - 20) < 1e-9);
});

test('screenValidators rejects out-of-range percentages and parseRankSort validates fields', () => {
  assert.throws(() => screenValidators(ALL, { maxCommissionPct: 120 }));
  assert.throws(() => screenValidators(ALL, { minUptimePct: -1 }));
  assert.equal(parseRankSort(undefined), 'net-apr');
  assert.equal(parseRankSort('share'), 'share');
  assert.throws(() => parseRankSort('name'));
});

test('fee discount tiers convert supply basis points to HYPE thresholds and names', () => {
  const tiers = buildFeeDiscountTiers([
    { bpsOfMaxSupply: '0.0', discount: '0.0' },
    { bpsOfMaxSupply: '0.0001', discount: '0.05' },
    { bpsOfMaxSupply: '0.001', discount: '0.1' },
    { bpsOfMaxSupply: '0.01', discount: '0.15' },
    { bpsOfMaxSupply: '0.1', discount: '0.2' },
    { bpsOfMaxSupply: '1.0', discount: '0.3' },
    { bpsOfMaxSupply: '5.0', discount: '0.4' }
  ]);
  assert.deepEqual(tiers.map((t) => t.minHypeExclusive), [0, 10, 100, 1000, 10000, 100000, 500000]);
  assert.deepEqual(tiers.map((t) => t.tier), ['None', 'Wood', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond']);
  assert.deepEqual(buildFeeDiscountTiers(undefined).map((t) => t.tier), tiers.map((t) => t.tier));
  assert.equal(tierName(20), 'Gold');
});

test('classifyFeeDiscount places staked HYPE on the ladder with strict thresholds', () => {
  const tiers = buildFeeDiscountTiers(undefined);
  assert.equal(classifyFeeDiscount(0, tiers).tier, 'None');
  assert.equal(classifyFeeDiscount(0, tiers).nextTier, 'Wood');
  assert.equal(classifyFeeDiscount(10, tiers).tier, 'None');
  assert.equal(classifyFeeDiscount(10.5, tiers).tier, 'Wood');
  assert.equal(classifyFeeDiscount(1000, tiers).tier, 'Bronze');
  const gold = classifyFeeDiscount(92341.10853605, tiers);
  assert.equal(gold.tier, 'Gold');
  assert.equal(gold.discountPct, 20);
  assert.equal(gold.nextTier, 'Platinum');
  assert.ok(Math.abs((gold.hypeToNextTier ?? 0) - 7658.89146396) < 1e-6);
  const top = classifyFeeDiscount(600000, tiers);
  assert.equal(top.tier, 'Diamond');
  assert.equal(top.nextTier, null);
  assert.equal(top.hypeToNextTier, null);
});

test('parseAddressList splits, lower-cases, de-duplicates, and validates addresses', () => {
  const list = parseAddressList([
    '0xA82FE73BBD768BC15D1EF2F6142A21FF8BD762AD,0x420a4ed7b6bb361da586868adec2f2bb9ab75e66',
    '0xa82fe73bbd768bc15d1ef2f6142a21ff8bd762ad',
    undefined
  ]);
  assert.deepEqual(list, [
    '0xa82fe73bbd768bc15d1ef2f6142a21ff8bd762ad',
    '0x420a4ed7b6bb361da586868adec2f2bb9ab75e66'
  ]);
  assert.deepEqual(parseAddressList(['0xa82fe73bbd768bc15d1ef2f6142a21ff8bd762ad 0x420a4ed7b6bb361da586868adec2f2bb9ab75e66']).length, 2);
  assert.throws(() => parseAddressList(['0x123']));
  assert.throws(() => parseAddressList([undefined, '']));
});

const AUDIT_INPUTS: AuditWalletInput[] = [
  {
    wallet: '0xa82fe73bbd768bc15d1ef2f6142a21ff8bd762ad',
    delegatedHype: 90000,
    undelegatedHype: 0,
    pendingWithdrawalHype: 0,
    nPendingWithdrawals: 0,
    estimatedAnnualHype: 1800,
    delegations: [{ validator: '0xA82FE73BBD768BC15D1EF2F6142A21FF8BD762AD', validatorName: 'Hyper Foundation 2', amountHype: 90000 }],
    fees: { activeDiscountPct: 20, stakedBpsOfMaxSupply: 0.9, stakingLink: null }
  },
  {
    wallet: '0x420a4ed7b6bb361da586868adec2f2bb9ab75e66',
    delegatedHype: 8000,
    undelegatedHype: 2500,
    pendingWithdrawalHype: 500,
    nPendingWithdrawals: 3,
    estimatedAnnualHype: 170,
    delegations: [
      { validator: '0x420a4ed7b6bb361da586868adec2f2bb9ab75e66', validatorName: 'Anchorage By Figment', amountHype: 5000 },
      { validator: '0xa82fe73bbd768bc15d1ef2f6142a21ff8bd762ad', validatorName: 'Hyper Foundation 2', amountHype: 3000 }
    ],
    fees: { activeDiscountPct: 20, stakedBpsOfMaxSupply: 0.1, stakingLink: null }
  },
  {
    wallet: '0xe3dde57073a6d04373ff6d30784f6c84b92e626b',
    delegatedHype: 2000,
    undelegatedHype: 0,
    pendingWithdrawalHype: 0,
    nPendingWithdrawals: 0,
    estimatedAnnualHype: 0,
    delegations: [{ validator: '0xe3dde57073a6d04373ff6d30784f6c84b92e626b', validatorName: 'Falcon Capital', amountHype: 2000 }],
    fees: { activeDiscountPct: 0, stakedBpsOfMaxSupply: 5, stakingLink: { tradingUser: '0x03e20e0b1c71dafdd9ccb826b4a3744d2df17c89', type: 'stakingUser' } }
  }
];

const META = { network: 'mainnet' as const, hypePriceUsd: 60, period: 'month' as const };

test('aggregateAudit combines balances, tiers, and validator concentration across wallets', () => {
  const report = aggregateAudit(AUDIT_INPUTS, buildFeeDiscountTiers(undefined), META);
  assert.equal(report.walletCount, 3);
  assert.equal(report.totals.delegatedHype, 100000);
  assert.equal(report.totals.undelegatedHype, 2500);
  assert.equal(report.totals.pendingWithdrawalHype, 500);
  assert.equal(report.totals.totalStakingHype, 103000);
  assert.equal(report.totals.totalStakingUsd, 103000 * 60);
  assert.ok(Math.abs(report.totals.weightedAprPct - 1.97) < 1e-9);
  assert.equal(report.totals.estimatedAnnualHype, 1970);

  const [a, b, c] = report.wallets;
  assert.equal(a.estimatedTier, 'Gold');
  assert.equal(b.stakedForDiscountHype, 10500);
  assert.equal(b.estimatedTier, 'Gold');
  assert.equal(b.topValidator, 'Anchorage By Figment');
  assert.equal(b.topValidatorSharePct, 62.5);
  assert.equal(b.validatorCount, 2);
  assert.equal(c.estimatedTier, 'Silver');
  assert.equal(c.activeDiscountPct, 0);
  assert.equal(c.linkedTradingUser, '0x03e20e0b1c71dafdd9ccb826b4a3744d2df17c89');

  assert.equal(report.validators.length, 3);
  assert.equal(report.validators[0].validatorName, 'Hyper Foundation 2');
  assert.equal(report.validators[0].delegatedHype, 93000);
  assert.equal(report.validators[0].walletCount, 2);
  assert.ok(Math.abs(report.validators[0].sharePct - 93) < 1e-9);
  assert.equal(report.concentration.topValidator, 'Hyper Foundation 2');
  assert.ok(Math.abs(report.concentration.topThreeSharePct - 100) < 1e-9);
  const expectedHhi = 0.93 ** 2 + 0.05 ** 2 + 0.02 ** 2;
  assert.ok(Math.abs(report.concentration.herfindahlIndex - expectedHhi) < 1e-4);
});

test('aggregateAudit keeps failed lookups as rows without affecting totals', () => {
  const report = aggregateAudit(
    [...AUDIT_INPUTS, { wallet: '0x0000000000000000000000000000000000000002', delegatedHype: 0, undelegatedHype: 0, pendingWithdrawalHype: 0, nPendingWithdrawals: 0, estimatedAnnualHype: 0, delegations: [], error: 'timeout' }],
    buildFeeDiscountTiers(undefined),
    META
  );
  assert.equal(report.walletCount, 4);
  assert.equal(report.wallets[3].ok, false);
  assert.equal(report.totals.delegatedHype, 100000);
  assert.ok(formatAuditReport(report).includes('Lookup failed: timeout'));
});

test('export format resolves from --format or the file extension', () => {
  assert.equal(resolveExportFormat('a.csv'), 'csv');
  assert.equal(resolveExportFormat('a.json'), 'json');
  assert.equal(resolveExportFormat('a.jsonl'), 'jsonl');
  assert.equal(resolveExportFormat('a.ndjson'), 'jsonl');
  assert.equal(resolveExportFormat('snapshot'), 'csv');
  assert.equal(resolveExportFormat('a.csv', 'jsonl'), 'jsonl');
  assert.throws(() => resolveExportFormat('a.csv', 'xml'));
});

test('CSV export escapes commas and quotes, JSONL writes one row per line', () => {
  assert.equal(csvCell('Alpha, "Big"'), '"Alpha, ""Big"""');
  assert.equal(csvCell(12.5), '12.5');
  assert.equal(csvCell(null), '');
  const csv = toCsv([{ a: 'x,y', b: 1 }], ['a', 'b']);
  assert.equal(csv, 'a,b\n"x,y",1\n');
  assert.equal(toJsonl([{ a: 1 }, { a: 2 }]), '{"a":1}\n{"a":2}\n');
  assert.equal(toJsonl([]), '');
});

function rankReport(): RankReport {
  const { screened, matched } = screenValidators(ALL, {}, 'net-apr');
  return {
    network: 'mainnet',
    hypePriceUsd: 50,
    totalValidators: 5,
    activeValidators: 4,
    jailedValidators: 1,
    totalStakedHype: 10_000_000,
    totalStakedUsd: 500_000_000,
    period: 'month',
    sortBy: 'net-apr',
    filters: { maxCommissionPct: null, minUptimePct: null, minSharePct: null, activeOnly: true },
    matchedValidators: matched,
    validators: screened
  };
}

test('rank and audit exports serialise to CSV, JSONL, and JSON', () => {
  const rr = rankReport();
  const rows = rankExportRows(rr);
  assert.equal(rows.length, 4);
  const csv = serialiseExport('csv', rows, RANK_EXPORT_COLUMNS, rr);
  const lines = csv.trim().split('\n');
  assert.equal(lines[0], RANK_EXPORT_COLUMNS.join(','));
  assert.equal(lines.length, 5);
  assert.ok(lines.some((l) => l.includes('"Alpha, ""Big"""')));
  const jsonl = serialiseExport('jsonl', rows, RANK_EXPORT_COLUMNS, rr).trim().split('\n');
  assert.equal(jsonl.length, 4);
  assert.equal(JSON.parse(jsonl[0]).rank, 1);
  const json = JSON.parse(serialiseExport('json', rows, RANK_EXPORT_COLUMNS, rr));
  assert.equal(json.validators.length, 4);

  const ar = aggregateAudit(AUDIT_INPUTS, buildFeeDiscountTiers(undefined), META);
  const arows = auditExportRows(ar);
  assert.equal(arows.length, 3);
  const acsv = serialiseExport('csv', arows, AUDIT_EXPORT_COLUMNS, ar).trim().split('\n');
  assert.equal(acsv[0], AUDIT_EXPORT_COLUMNS.join(','));
  assert.equal(acsv.length, 4);
  assert.equal(JSON.parse(serialiseExport('json', arows, AUDIT_EXPORT_COLUMNS, ar)).walletCount, 3);
});

test('text formatters render ranking filters and audit summaries', () => {
  const text = formatRankReport(rankReport());
  assert.ok(text.includes('Hyperliquid Validator Ranking (mainnet)'));
  assert.ok(text.includes('Active only'));
  assert.ok(text.includes('Net APR'));
  const audit = formatAuditReport(aggregateAudit(AUDIT_INPUTS, buildFeeDiscountTiers(undefined), META));
  assert.ok(audit.includes('3 wallets'));
  assert.ok(audit.includes('Validator concentration'));
  assert.ok(audit.includes('staking user linked to 0x03e2...7c89'));
});

test('CLI rejects invalid rank and audit flags before any network call', () => {
  const cli = join(process.cwd(), 'dist', 'src', 'cli.js');
  const run = (args: string[]) => {
    try {
      execFileSync(process.execPath, [cli, ...args], { stdio: 'pipe' });
      return { code: 0, err: '' };
    } catch (e) {
      const err = e as { status: number; stderr: Buffer };
      return { code: err.status, err: err.stderr.toString() };
    }
  };
  assert.equal(run(['rank', '--format', 'csv']).code, 1);
  assert.match(run(['rank', '--sort', 'foo']).err, /Invalid --sort/);
  assert.match(run(['rank', '--min-uptime', '101']).err, /between 0 and 100/);
  assert.match(run(['audit']).err, /Usage: hl-stake audit/);
  assert.match(run(['audit', '--addresses', '0x123']).err, /Invalid wallet address/);
  assert.match(run(['audit', '--format', 'xml', '--out', 'x', '0xa82fe73bbd768bc15d1ef2f6142a21ff8bd762ad']).err, /Invalid --format/);
  const help = execFileSync(process.execPath, [cli, '--help']).toString();
  assert.ok(help.includes('hl-stake rank'));
  assert.ok(help.includes('hl-stake audit'));
});
