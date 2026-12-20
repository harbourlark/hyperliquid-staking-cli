import test from 'node:test';
import assert from 'node:assert/strict';
import type { ValidatorSummary } from '@siebly/hyperliquid-api';
import {
  aprToApyPct,
  findValidator,
  hypeToWei,
  isEthAddress,
  rankValidators,
  weiToHype
} from '../src/math.js';
import { rewardsToCsv } from '../src/format.js';

const MOCK_VALIDATORS: ValidatorSummary[] = [
  {
    validator: '0x1111111111111111111111111111111111111111',
    signer: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    name: 'Alpha Validator',
    description: 'Primary node',
    nRecentBlocks: 1200,
    stake: 500_000_000_000_000, // 5,000,000 HYPE
    isJailed: false,
    unjailableAfter: null,
    isActive: true,
    commission: '0.03',
    stats: [
      ['day', { uptimeFraction: '1.0', predictedApr: '0.022', nSamples: 1440 }],
      ['week', { uptimeFraction: '0.999', predictedApr: '0.0215', nSamples: 10080 }],
      ['month', { uptimeFraction: '0.9995', predictedApr: '0.021', nSamples: 43200 }]
    ]
  },
  {
    validator: '0x2222222222222222222222222222222222222222',
    signer: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    name: 'Beta Node',
    description: 'Low commission node',
    nRecentBlocks: 980,
    stake: 200_000_000_000_000, // 2,000,000 HYPE
    isJailed: false,
    unjailableAfter: null,
    isActive: true,
    commission: '0.01',
    stats: [
      ['day', { uptimeFraction: '0.998', predictedApr: '0.024', nSamples: 1440 }],
      ['week', { uptimeFraction: '0.998', predictedApr: '0.0235', nSamples: 10080 }],
      ['month', { uptimeFraction: '0.997', predictedApr: '0.023', nSamples: 43200 }]
    ]
  },
  {
    validator: '0x3333333333333333333333333333333333333333',
    signer: '0xcccccccccccccccccccccccccccccccccccccccc',
    name: 'Jailed Node',
    description: 'Offline',
    nRecentBlocks: 0,
    stake: 100_000_000_000_000, // 1,000,000 HYPE
    isJailed: true,
    unjailableAfter: 1800000000000,
    isActive: false,
    commission: '0.05',
    stats: [
      ['day', { uptimeFraction: '0.0', predictedApr: '0.0', nSamples: 0 }],
      ['week', { uptimeFraction: '0.0', predictedApr: '0.0', nSamples: 0 }],
      ['month', { uptimeFraction: '0.0', predictedApr: '0.0', nSamples: 0 }]
    ]
  }
];

test('hypeToWei and weiToHype convert exact 8-decimal amounts without drift', () => {
  assert.equal(hypeToWei('1'), 100_000_000);
  assert.equal(hypeToWei('12.3456789'), 1_234_567_890);
  assert.equal(hypeToWei('0.00000001'), 1);
  assert.equal(weiToHype(500_000_000_000_000), 5_000_000);
  assert.throws(() => hypeToWei('0'));
  assert.throws(() => hypeToWei('-5'));
  assert.throws(() => hypeToWei('1.123456789'));
});

test('aprToApyPct computes daily compounded yield', () => {
  const apy = aprToApyPct(0.022);
  assert.ok(apy > 2.22 && apy < 2.23, `Expected ~2.224%, got ${apy}`);
  assert.equal(aprToApyPct(0), 0);
});

test('rankValidators filters active validators and sorts by stake, apr, and commission', () => {
  const byStake = rankValidators(MOCK_VALIDATORS, 50, { sortBy: 'stake', activeOnly: true });
  assert.equal(byStake.totalStakedHype, 8_000_000);
  assert.equal(byStake.activeCount, 2);
  assert.equal(byStake.jailedCount, 1);
  assert.equal(byStake.ranked.length, 2);
  assert.equal(byStake.ranked[0].name, 'Alpha Validator');
  assert.equal(byStake.ranked[0].stakeSharePct, 62.5);

  const byApr = rankValidators(MOCK_VALIDATORS, 50, { sortBy: 'apr', period: 'month', activeOnly: true });
  assert.equal(byApr.ranked[0].name, 'Beta Node');

  const byComm = rankValidators(MOCK_VALIDATORS, 50, { sortBy: 'commission', activeOnly: true });
  assert.equal(byComm.ranked[0].name, 'Beta Node');
});

test('findValidator resolves exact address, name, and case-insensitive substring', () => {
  const { ranked } = rankValidators(MOCK_VALIDATORS, 50, { activeOnly: false });
  assert.equal(findValidator(ranked, '0x2222222222222222222222222222222222222222').name, 'Beta Node');
  assert.equal(findValidator(ranked, 'alpha').name, 'Alpha Validator');
  assert.throws(() => findValidator(ranked, 'unknown-node'));
});

test('isEthAddress validates 40-hex 0x addresses', () => {
  assert.equal(isEthAddress('0xa82fe73bbd768bc15d1ef2f6142a21ff8bd762ad'), true);
  assert.equal(isEthAddress('0x1234'), false);
  assert.equal(isEthAddress('not-an-address'), false);
});

test('rewardsToCsv outputs header and formatted rows', () => {
  const csv = rewardsToCsv([
    { time: 1797724800043, isoTime: '2026-12-20T00:00:00.043Z', source: 'delegation', amountHype: 5.47846118, amountUsd: 367.456 }
  ]);
  assert.ok(csv.startsWith('timestamp_ms,iso_utc,source,amount_hype,amount_usd\n'));
  assert.ok(csv.includes('5.47846118,367.4560'));
});
