import { appendFile, mkdir } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { dirname } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { RestClient } from '@siebly/hyperliquid-api';
import { createRestClient } from './client.js';
import { HYPE_WEI_FACTOR, isEthAddress } from './math.js';

export interface StakingSnapshot {
  network: 'mainnet' | 'testnet';
  capturedAt: string;
  validators: Array<{
    address: string;
    name: string;
    stakeHype: number;
    commissionPercent: number;
    active: boolean;
    jailed: boolean;
  }>;
  wallets: Array<{
    address: string;
    delegatedHype: number;
    undelegatedHype: number;
    pendingWithdrawalHype: number;
    pendingWithdrawals: number;
    latestRewardTime: number | null;
    delegations: Array<{
      validator: string;
      amountHype: number;
      lockedUntil: number;
      locked: boolean;
    }>;
  }>;
}

export interface StakingChange {
  severity: 'info' | 'warning';
  type:
    | 'validator-added'
    | 'validator-removed'
    | 'validator-status'
    | 'validator-commission'
    | 'delegation-changed'
    | 'delegation-unlocked'
    | 'withdrawal-changed'
    | 'reward-received';
  subject: string;
  validator: string | null;
  message: string;
}

export type StakingMonitorClient = Pick<
  RestClient,
  'getValidatorSummaries' | 'getStakingSummary' | 'getStakingDelegations' | 'getStakingRewards'
>;

export interface StakingMonitorOptions {
  testnet?: boolean;
  wallets?: string[];
  client?: StakingMonitorClient;
}

function number(value: string | number, label: string): number {
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error('Invalid numeric value for ' + label + '.');
  return n;
}

export function normaliseMonitorWallets(wallets: string[]): string[] {
  const result = new Set<string>();
  for (const wallet of wallets) {
    const value = wallet.trim();
    if (!isEthAddress(value)) throw new Error('Invalid wallet address: ' + wallet);
    result.add(value.toLowerCase());
  }
  if (result.size > 20) throw new Error('Monitor at most 20 wallets.');
  return [...result];
}

export async function captureStakingSnapshot(
  options: StakingMonitorOptions = {}
): Promise<StakingSnapshot> {
  const wallets = normaliseMonitorWallets(options.wallets ?? []);
  const client = options.client ?? createRestClient({ testnet: options.testnet });
  const validators = await client.getValidatorSummaries();
  const snapshot: StakingSnapshot = {
    network: options.testnet ? 'testnet' : 'mainnet',
    capturedAt: new Date().toISOString(),
    validators: validators.map((v) => ({
      address: v.validator.toLowerCase(),
      name: v.name,
      stakeHype: v.stake / HYPE_WEI_FACTOR,
      commissionPercent: number(v.commission, 'commission') * 100,
      active: v.isActive,
      jailed: v.isJailed
    })),
    wallets: []
  };
  for (const address of wallets) {
    const [summary, delegations, rewards] = await Promise.all([
      client.getStakingSummary({ user: address }),
      client.getStakingDelegations({ user: address }),
      client.getStakingRewards({ user: address })
    ]);
    const now = Date.now();
    snapshot.wallets.push({
      address,
      delegatedHype: number(summary.delegated, 'delegated'),
      undelegatedHype: number(summary.undelegated, 'undelegated'),
      pendingWithdrawalHype: number(summary.totalPendingWithdrawal, 'pending withdrawals'),
      pendingWithdrawals: summary.nPendingWithdrawals,
      latestRewardTime: rewards.length ? Math.max(...rewards.map((r) => r.time)) : null,
      delegations: delegations.map((d) => ({
        validator: d.validator.toLowerCase(),
        amountHype: number(d.amount, 'delegation'),
        lockedUntil: d.lockedUntilTimestamp,
        locked: d.lockedUntilTimestamp > now
      }))
    });
  }
  return snapshot;
}

export function diffStakingSnapshots(
  before: StakingSnapshot,
  after: StakingSnapshot
): StakingChange[] {
  if (before.network !== after.network) {
    throw new Error('Cannot compare snapshots from different networks.');
  }
  const changes: StakingChange[] = [];
  const oldValidators = new Map(before.validators.map((v) => [v.address, v]));
  const newValidators = new Map(after.validators.map((v) => [v.address, v]));
  const name = (address: string) =>
    newValidators.get(address)?.name ?? oldValidators.get(address)?.name ?? address;

  for (const v of after.validators) {
    const old = oldValidators.get(v.address);
    if (!old) {
      changes.push({
        severity: 'info', type: 'validator-added', subject: v.address,
        validator: v.address, message: v.name + ' joined the validator list.'
      });
      continue;
    }
    if (old.active !== v.active || old.jailed !== v.jailed) {
      const status = v.jailed ? 'jailed' : v.active ? 'active' : 'inactive';
      changes.push({
        severity: v.active && !v.jailed ? 'info' : 'warning',
        type: 'validator-status', subject: v.address, validator: v.address,
        message: v.name + ' is now ' + status + '.'
      });
    }
    if (old.commissionPercent !== v.commissionPercent) {
      changes.push({
        severity: v.commissionPercent > old.commissionPercent ? 'warning' : 'info',
        type: 'validator-commission', subject: v.address, validator: v.address,
        message: v.name + ' commission changed from ' + old.commissionPercent +
          '% to ' + v.commissionPercent + '%.'
      });
    }
  }
  for (const v of before.validators) {
    if (!newValidators.has(v.address)) {
      changes.push({
        severity: 'warning', type: 'validator-removed', subject: v.address,
        validator: v.address, message: v.name + ' was removed from the validator list.'
      });
    }
  }

  for (const wallet of after.wallets) {
    const old = before.wallets.find((w) => w.address === wallet.address);
    if (!old) continue;
    const previous = new Map(old.delegations.map((d) => [d.validator, d]));
    const current = new Map(wallet.delegations.map((d) => [d.validator, d]));
    for (const validator of new Set([...previous.keys(), ...current.keys()])) {
      const a = previous.get(validator);
      const b = current.get(validator);
      if ((a?.amountHype ?? 0) !== (b?.amountHype ?? 0)) {
        changes.push({
          severity: 'info', type: 'delegation-changed', subject: wallet.address, validator,
          message: 'Delegation to ' + name(validator) + ' changed from ' +
            (a?.amountHype ?? 0) + ' to ' + (b?.amountHype ?? 0) + ' HYPE.'
        });
      }
      if (a?.locked && b && !b.locked) {
        changes.push({
          severity: 'info', type: 'delegation-unlocked', subject: wallet.address, validator,
          message: 'Delegation to ' + name(validator) + ' is now unlocked.'
        });
      }
    }
    if (
      old.pendingWithdrawalHype !== wallet.pendingWithdrawalHype ||
      old.pendingWithdrawals !== wallet.pendingWithdrawals ||
      old.undelegatedHype !== wallet.undelegatedHype
    ) {
      changes.push({
        severity: 'info', type: 'withdrawal-changed', subject: wallet.address, validator: null,
        message: 'Undelegated HYPE: ' + wallet.undelegatedHype +
          '; pending withdrawals: ' + wallet.pendingWithdrawals +
          ' (' + wallet.pendingWithdrawalHype + ' HYPE).'
      });
    }
    if (
      wallet.latestRewardTime !== null &&
      (old.latestRewardTime === null || wallet.latestRewardTime > old.latestRewardTime)
    ) {
      changes.push({
        severity: 'info', type: 'reward-received', subject: wallet.address, validator: null,
        message: 'New staking reward recorded at ' + new Date(wallet.latestRewardTime).toISOString() + '.'
      });
    }
  }
  return changes;
}

export interface StakingWatchEvent {
  network: 'mainnet' | 'testnet';
  time: string;
  event: 'initial' | 'change' | 'error';
  snapshot?: StakingSnapshot;
  changes?: StakingChange[];
  error?: string;
}

export interface StakingWatchOptions extends StakingMonitorOptions {
  intervalSeconds?: number;
  /** Number of polls. Omit to run until aborted. */
  count?: number;
  out?: string;
  warningsOnly?: boolean;
  /** Exclude changes to validators in which the monitored wallets have no stake. */
  relevantOnly?: boolean;
  signal?: AbortSignal;
  onEvent: (event: StakingWatchEvent) => void;
}

export async function watchStaking(options: StakingWatchOptions): Promise<void> {
  const interval = options.intervalSeconds ?? 60;
  const count = options.count ?? Infinity;
  if (!Number.isInteger(interval) || interval < 10 || interval > 86400) {
    throw new Error('--interval must be an integer between 10 and 86400 seconds.');
  }
  if (count !== Infinity && (!Number.isInteger(count) || count < 1)) {
    throw new Error('--count must be a positive integer.');
  }
  const wallets = normaliseMonitorWallets(options.wallets ?? []);
  if (options.relevantOnly && wallets.length === 0) {
    throw new Error('--relevant-only requires at least one wallet.');
  }
  const client = options.client ?? createRestClient({ testnet: options.testnet });
  const network = options.testnet ? 'testnet' : 'mainnet';
  if (options.out) await mkdir(dirname(options.out), { recursive: true });
  let previous: StakingSnapshot | undefined;
  for (let i = 0; i < count && !options.signal?.aborted; i += 1) {
    let event: StakingWatchEvent | undefined;
    try {
      const current = await captureStakingSnapshot({ ...options, client, wallets });
      if (!previous) {
        event = { network, time: current.capturedAt, event: 'initial', snapshot: current };
      } else {
        let changes = diffStakingSnapshots(previous, current);
        if (options.warningsOnly) changes = changes.filter((c) => c.severity === 'warning');
        if (options.relevantOnly) {
          const relevant = new Set(
            [...previous.wallets, ...current.wallets].flatMap((w) =>
              w.delegations.map((d) => d.validator)
            )
          );
          changes = changes.filter((c) => c.type !== 'validator-added' &&
            (c.validator === null || relevant.has(c.validator) ||
              !['validator-removed', 'validator-status', 'validator-commission'].includes(c.type)));
        }
        if (changes.length) event = { network, time: current.capturedAt, event: 'change', changes };
      }
      previous = current;
    } catch (error) {
      event = {
        network, time: new Date().toISOString(), event: 'error',
        error: error instanceof Error ? error.message : String(error)
      };
    }
    if (event) {
      // Recording failures stop the monitor instead of silently losing events.
      if (options.out) await appendFile(options.out, JSON.stringify(event) + '\n');
      options.onEvent(event);
    }
    if (i + 1 < count && !options.signal?.aborted) {
      try {
        await sleep(interval * 1000, undefined, { signal: options.signal });
      } catch (error) {
        if (!options.signal?.aborted) throw error;
      }
    }
  }
}

const page = [
  '<!doctype html><html lang="en-GB"><meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width,initial-scale=1">',
  '<title>HYPE staking monitor</title>',
  '<style>body{font:16px system-ui;margin:2rem;color:#222}table{border-collapse:collapse;width:100%;margin-bottom:2rem}td,th{text-align:left;padding:.5rem;border-bottom:1px solid #ddd}.warning{color:#a33}</style>',
  '<h1>HYPE staking monitor</h1><p id="status">Loading...</p>',
  '<h2>Wallets</h2><section id="wallets"></section>',
  '<h2>Recent changes</h2><ul id="changes"></ul>',
  '<h2>Validators</h2><input id="q" aria-label="Search validators" placeholder="Search validators">',
  '<table><thead><tr><th>Validator</th><th>Stake (HYPE)</th><th>Commission (%)</th><th>Status</th></tr></thead><tbody id="validators"></tbody></table>',
  '<script>',
  'const fmt=n=>Number(n).toLocaleString("en-GB",{maximumFractionDigits:3});',
  'function el(tag,text){const e=document.createElement(tag);e.textContent=text;return e;}',
  'function table(headers,rows){const t=document.createElement("table");for(const row of [headers,...rows]){const tr=document.createElement("tr");row.forEach((v,i)=>tr.append(el(row===headers?"th":"td",v)));t.append(tr);}return t;}',
  'let data=null;function render(){if(!data||!data.snapshot)return;const s=data.snapshot;const names=new Map(s.validators.map(v=>[v.address,v.name]));',
  'const q=document.getElementById("q").value.toLowerCase();const body=document.getElementById("validators");body.replaceChildren();',
  'for(const v of [...s.validators].sort((a,b)=>b.stakeHype-a.stakeHype)){if(!v.name.toLowerCase().includes(q)&&!v.address.includes(q))continue;const tr=document.createElement("tr");for(const x of [v.name,fmt(v.stakeHype),fmt(v.commissionPercent),v.jailed?"Jailed":v.active?"Active":"Inactive"])tr.append(el("td",x));body.append(tr);}}',
  'async function load(){try{const r=await fetch("/api/staking");if(!r.ok)throw new Error(await r.text());data=await r.json();const s=data.snapshot;const w=document.getElementById("wallets");w.replaceChildren();',
  'if(!s.wallets.length)w.append(el("p","No wallets configured."));for(const a of s.wallets){w.append(el("h3",a.address));w.append(el("p",fmt(a.delegatedHype)+" HYPE delegated, "+fmt(a.undelegatedHype)+" undelegated, "+fmt(a.pendingWithdrawalHype)+" pending withdrawal"));w.append(table(["Validator","HYPE","Unlock time"],a.delegations.map(d=>[names.get?names.get(d.validator)||d.validator:d.validator,fmt(d.amountHype),d.locked?new Date(d.lockedUntil).toISOString():"Unlocked"])));}',
  'const c=document.getElementById("changes");c.replaceChildren();for(const x of [...data.changes].reverse()){const li=el("li",x.time+" "+x.subject+": "+x.message);if(x.severity==="warning")li.className="warning";c.append(li);}',
  'if(!data.changes.length)c.append(el("li","No changes detected yet."));document.getElementById("status").textContent=s.network+" | "+new Date(s.capturedAt).toLocaleString("en-GB");render();',
  '}catch(e){document.getElementById("status").textContent=String(e);}}',
  'document.getElementById("q").addEventListener("input",render);load();setInterval(load,30000);',
  '</script></html>'
].join('');

export async function startStakingDashboard(
  options: StakingMonitorOptions & { port?: number } = {}
): Promise<{ server: Server; url: string }> {
  const port = options.port ?? 3000;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('--port must be an integer between 0 and 65535.');
  }
  const wallets = normaliseMonitorWallets(options.wallets ?? []);
  const client = options.client ?? createRestClient({ testnet: options.testnet });
  type Data = { snapshot: StakingSnapshot; changes: Array<StakingChange & { time: string }> };
  let cached: Data | undefined;
  let cachedAt = 0;
  let pending: Promise<Data> | undefined;
  function getData(): Promise<Data> {
    if (cached && Date.now() - cachedAt < 15000) return Promise.resolve(cached);
    if (pending) return pending;
    pending = captureStakingSnapshot({ ...options, client, wallets })
      .then((snapshot) => {
        const added = cached
          ? diffStakingSnapshots(cached.snapshot, snapshot).map((c) => ({
              ...c, time: snapshot.capturedAt
            }))
          : [];
        cached = { snapshot, changes: [...(cached?.changes ?? []), ...added].slice(-100) };
        cachedAt = Date.now();
        return cached;
      })
      .finally(() => { pending = undefined; });
    return pending;
  }
  const server = createServer(async (req, res) => {
    const address = server.address();
    const actualPort = address && typeof address === 'object' ? address.port : port;
    if (req.headers.host !== '127.0.0.1:' + actualPort && req.headers.host !== 'localhost:' + actualPort) {
      res.writeHead(403).end('Forbidden host');
      return;
    }
    if (req.method !== 'GET') {
      res.writeHead(405, { Allow: 'GET' }).end('Method not allowed');
      return;
    }
    try {
      const path = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
      if (path === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(page);
      } else if (path === '/api/staking') {
        const data = await getData();
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store'
        }).end(JSON.stringify(data));
      } else {
        res.writeHead(404).end('Not found');
      }
    } catch (error) {
      res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' })
        .end(error instanceof Error ? error.message : String(error));
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve();
    });
  });
  const address = server.address();
  const actualPort = address && typeof address === 'object' ? address.port : port;
  return { server, url: 'http://127.0.0.1:' + actualPort };
}
