import test from 'node:test';
import assert from 'node:assert/strict';
import {
  captureStakingSnapshot,
  diffStakingSnapshots,
  startStakingDashboard,
  watchStaking,
  type StakingMonitorClient,
  type StakingWatchEvent
} from '../src/monitor.js';

const V = '0x1111111111111111111111111111111111111111';
const U = '0x2222222222222222222222222222222222222222';

function fake() {
  const state = { jailed: false, fail: false, amount: '10', reward: 1000 };
  const client: StakingMonitorClient = {
    async getValidatorSummaries() {
      if (state.fail) throw new Error('Temporary failure');
      return [{
        validator: V, signer: V, name: 'Validator', description: '',
        nRecentBlocks: 1, stake: 1000000000, isJailed: state.jailed,
        unjailableAfter: null, isActive: !state.jailed, commission: '0.02', stats: []
      }];
    },
    async getStakingSummary() {
      return { delegated: state.amount, undelegated: '0', totalPendingWithdrawal: '0', nPendingWithdrawals: 0 };
    },
    async getStakingDelegations() {
      return [{ validator: V, amount: state.amount, lockedUntilTimestamp: 0 }];
    },
    async getStakingRewards() {
      return [{ time: state.reward, source: 'delegation', totalAmount: '1' }];
    }
  };
  return { state, client };
}

test('staking monitor detects validator, delegation, unlock and reward changes', async () => {
  const { state, client } = fake();
  const before = await captureStakingSnapshot({ client, wallets: [U, U.toUpperCase().replace('0X', '0x')] });
  assert.equal(before.wallets.length, 1);
  before.wallets[0].delegations[0].locked = true;
  state.jailed = true;
  state.amount = '11';
  state.reward = 2000;
  const after = await captureStakingSnapshot({ client, wallets: [U] });
  assert.deepEqual(
    diffStakingSnapshots(before, after).map((c) => c.type),
    ['validator-status', 'delegation-changed', 'delegation-unlocked', 'reward-received']
  );
  assert.throws(() => diffStakingSnapshots(before, { ...after, network: 'testnet' }), /different networks/);
});

test('staking watch records polling errors and respects warnings-only', async () => {
  const { state, client } = fake();
  const events: StakingWatchEvent[] = [];
  state.fail = true;
  await watchStaking({
    client, count: 1, warningsOnly: true,
    onEvent: (e) => events.push(e)
  });
  assert.equal(events[0].event, 'error');
  await assert.rejects(watchStaking({ client, intervalSeconds: 1, onEvent() {} }), /interval/);
  await assert.rejects(captureStakingSnapshot({ client, wallets: ['invalid'] }), /Invalid wallet/);
});

test('staking dashboard serves local HTML and JSON', async () => {
  const { client } = fake();
  const { server, url } = await startStakingDashboard({ client, wallets: [U], port: 0 });
  try {
    const html = await fetch(url);
    assert.equal(html.status, 200);
    assert.match(await html.text(), /HYPE staking monitor/);
    const data = await (await fetch(url + '/api/staking')).json() as { snapshot: { wallets: unknown[] } };
    assert.equal(data.snapshot.wallets.length, 1);
    assert.equal((await fetch(url + '/missing')).status, 404);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
