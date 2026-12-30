# hyperliquid-staking-cli

TypeScript CLI and library for Hyperliquid HYPE staking, validator APR and APY rankings, validator screening by commission, uptime, and net APR, multi-wallet staking and fee discount audits, wallet delegation status, staking reward tracking, L1 governance votes, and dry-run-first staking transactions.

Built on [`@siebly/hyperliquid-api`](https://www.npmjs.com/package/@siebly/hyperliquid-api), the leading community maintained open-source SDK for Hyperliquid. Full method reference lives in the [Hyperliquid SDK documentation](https://docs.siebly.com/hyperliquid/).

![hyperliquid-staking-cli live terminal demo](https://raw.githubusercontent.com/harbourlark/hyperliquid-staking-cli/main/assets/demo.gif)

## What it covers

- **Validator rankings (`validators`, `validator`)**: Rank all Hyperliquid validators by stake, predicted APR, commission, or uptime over 24h, 7d, or 30d windows via `RestClient.getValidatorSummaries()`.
- **Validator screening (`rank`)**: Screen active, unjailed validators with `--max-commission`, `--min-uptime`, and `--min-share`, then sort by estimated net APR after commission, gross APR, commission, uptime, stake, or stake share.
- **Multi-wallet staking audit (`audit`)**: Combine delegated HYPE, undelegated balances, pending unstake withdrawals, estimated HYPE trading fee discount tier, the staking discount reported for each account, and validator concentration across several `0x...` wallets.
- **Structured exports (`--out`, `--format`)**: Save validator rankings and staking audits as CSV, JSON, or JSONL snapshots.
- **Wallet delegation status (`status`)**: Inspect any public `0x...` wallet's delegated HYPE, undelegated balance, pending withdrawals, per-validator lockup timestamps, and weighted APR using `getStakingSummary()` and `getStakingDelegations()`.
- **Staking rewards & CSV export (`rewards`)**: Summarise delegation and commission payouts over 7d, 30d, and all-time windows via `getStakingRewards()`, with optional `--csv` export for accounting records.
- **Staking history (`history`)**: Review spot-to-staking deposits, delegations, undelegations, and withdrawal phases via `getStakingHistory()`.
- **Staking APR and APY calculator (`yield`)**: Project daily, monthly, and annual HYPE and USD returns (simple APR and daily-compounded APY) against live validator rates.
- **Validator L1 governance votes (`votes`)**: List active validator L1 votes and quorum status via `getValidatorL1Votes()`.
- **Dry-run-first staking writes (`deposit`, `withdraw`, `delegate`, `undelegate`)**: Preview exact 8-decimal `wei` payloads first; broadcast only when `--live` and `HL_PRIVATE_KEY` are supplied.

All read commands work without an API key or private key on both mainnet and `--testnet`.

## Quick start

Requires Node.js 20 or later.

From npm, with Node.js 20 or newer:

```bash
# Run without installing
npx --yes hyperliquid-staking-cli --help

# Or install globally, which adds the hl-stake command
npm install -g hyperliquid-staking-cli
hl-stake --help
```

Or from a clone of this repository:

```bash
git clone https://github.com/harbourlark/hyperliquid-staking-cli.git
cd hyperliquid-staking-cli
npm install
npm run build
```

Run any read command directly:

```bash
# Rank active mainnet validators by 30-day predicted APR
node dist/cli.js validators --sort apr --limit 10

# Inspect a single validator by name or 0x address
node dist/cli.js validator "Hyper Foundation 2"

# Check staking summary and active delegations for any public wallet
node dist/cli.js status 0xa82fe73bbd768bc15d1ef2f6142a21ff8bd762ad

# Export staking reward payouts to CSV
node dist/cli.js rewards 0xa82fe73bbd768bc15d1ef2f6142a21ff8bd762ad --csv rewards.csv

# Estimate staking returns for 1,000 HYPE
node dist/cli.js yield --amount 1000

# Screen validators charging at most 2% commission with at least 99.95% uptime
node dist/cli.js rank --max-commission 2 --min-uptime 99.95 --limit 6

# Audit staking balances and fee discount tiers across several wallets
node dist/cli.js audit --addresses 0xa82fe73bbd768bc15d1ef2f6142a21ff8bd762ad,0x420a4ed7b6bb361da586868adec2f2bb9ab75e66,0xe3dde57073a6d04373ff6d30784f6c84b92e626b,0xabcdeff4b3727b83a23697500eef089020df2cd2

# Save a validator ranking snapshot as CSV
node dist/cli.js rank --max-commission 2 --min-uptime 99.95 --limit 6 --out validators-ranked.csv

# Query Hyperliquid testnet validators
node dist/cli.js validators --testnet --limit 10
```

Add `--json` to any command for machine-readable output.

## Validator screening and multi-wallet audits (v1.1.0)

### `rank`: validator screening by commission, uptime, stake share, and net APR

`rank` reads live validator summaries through `RestClient.getValidatorSummaries()` and keeps active, unjailed validators unless `--all` is passed. The predicted APR returned by Hyperliquid is the rate delegators receive after validator commission, so it is shown as **Net APR**. **Gross APR** is the rate before commission, calculated as net APR divided by `1 - commission`. Stake share is measured against all staked HYPE, including jailed and inactive validators.

| Flag | Meaning |
|---|---|
| `--max-commission <pct>` | Keep validators charging at most this commission percentage |
| `--min-uptime <pct>` | Keep validators with at least this uptime percentage over the chosen period |
| `--min-share <pct>` | Keep validators holding at least this share of all staked HYPE |
| `--active-only` | Keep active, unjailed validators (the default) |
| `--all` | Include jailed and inactive validators |
| `--sort net-apr\|apr\|commission\|uptime\|stake\|share` | Sort order (default `net-apr`) |
| `--period day\|week\|month` | Stats window (default `month`) |
| `--limit <n>` | Rows to show (default 15, `0` shows every match) |
| `--out <file>` | Write the ranking to a file |
| `--format csv\|json\|jsonl` | Export format (defaults to the file extension, otherwise CSV) |

### `audit`: multi-wallet staking and fee discount audit

`audit` accepts wallets as positional arguments or as a comma-separated `--addresses` list. For each wallet it reads `getStakingSummary()`, `getStakingDelegations()`, and `getUserFees()`. The fee discount ladder comes from the account fee schedule, where each tier applies once staked HYPE passes its threshold (Wood above 10 HYPE, Bronze above 100, Silver above 1,000, Gold above 10,000, Platinum above 100,000, Diamond above 500,000). The estimated tier uses each wallet's delegated plus undelegated HYPE, and **Active Disc.** shows the staking discount reported for the account, which can differ when staking is linked to another trading address. The concentration table groups delegated HYPE by validator across all wallets and reports the top validator share, the top three share, and the Herfindahl index (1 means all delegated HYPE sits with one validator).

CSV and JSONL exports write one row per validator for `rank` and one row per wallet for `audit`. JSON exports write the full report.

## Monitor staking changes

```bash
# Watch validators and a wallet every minute, saving events as JSONL
hl-stake watch 0x000000000056f99d36b6f2e0c51fd41496bbacb8 --interval 60 --out staking-events.jsonl

# Report only changes concerning these wallets and their validators
hl-stake watch --addresses 0x000000000056f99d36b6f2e0c51fd41496bbacb8 --count 5 --relevant-only --json

# Open a local browser dashboard at http://127.0.0.1:3000
hl-stake dashboard 0x000000000056f99d36b6f2e0c51fd41496bbacb8 --port 3000
```

`watch` polls public staking data and reports validator status and commission changes, delegation changes and unlocks, withdrawals and new rewards. The first event contains the initial snapshot. Use `--warnings-only` to report only jailed or inactive validators, removed validators and commission increases. A failed poll is recorded as an error and monitoring continues; the next successful poll is compared with the last successful snapshot. Press Ctrl+C to stop. With no wallets, both commands monitor validators only.

`dashboard` listens only on localhost. `/api/staking` returns the current snapshot and up to 100 recent changes as JSON, with a 15-second cache. Both commands are read-only. The library exports `watchStaking`, `captureStakingSnapshot`, `diffStakingSnapshots` and `startStakingDashboard`.

## Combined staking reward reports

Combine staking rewards from several public wallets and group them by UTC day, week or month, or by wallet or reward source. Weeks start on Monday. Both `--from` and `--to` include the whole UTC date.

```sh
hl-stake rewards-report 0xa23b4556090260828ff3f939d2dbdd4f318b5f1f --group-by month --json
hl-stake rewards-report --wallets-file wallets.txt --group-by week --from 2026-01-01 --to 2026-03-31 --fill-gaps --out rewards.csv
hl-stake rewards-report --addresses 0xa23b4556090260828ff3f939d2dbdd4f318b5f1f --group-by source
```

A wallet file contains one or more addresses per line; text after `#` is a comment. The command accepts up to 50 wallets and removes duplicate addresses. `--fill-gaps` adds zero rows for periods without recorded rewards. If any wallet request fails, the command exits with an error instead of exporting an incomplete report. CSV and JSONL exports contain the grouped rows, while JSON also includes per-wallet totals. USD values use the current HYPE price, not the price when each reward was paid. The report covers the reward history returned by Hyperliquid.

## Example output

```text
$ hl-stake rank --max-commission 2 --min-uptime 99.95 --limit 6
Hyperliquid Validator Ranking (mainnet) | HYPE $65.947 | 27/35 active | Total Staked: 437.77M HYPE ($28.87B)
Period: month | Sorted by: net-apr | Active only | Commission <= 2.00% | Uptime >= 99.95% | Matched: 8

 #  Validator                 Stake (HYPE)   Share    Comm  Gross APR   Net APR   Net APY   Uptime  Status
----------------------------------------------------------------------------------------------------------
 1  infinitefield.xyz               16.93M    3.9%    0.0%      2.24%     2.24%     2.27%  100.00%  active
 2  CMI                              9.34M    2.1%    0.0%      2.24%     2.24%     2.27%  100.00%  active
 3  HyperStake                       6.18M    1.4%    0.0%      2.24%     2.24%     2.27%  100.00%  active
 4  Flowdex                          2.70M    0.6%    0.0%      2.24%     2.24%     2.27%  100.00%  active
 5  Hypurrscanning                  23.31M    5.3%    1.0%      2.24%     2.22%     2.24%  100.00%  active
 6  Alphaticks                       4.39M    1.0%    1.0%      2.24%     2.22%     2.24%  100.00%  active
```

```text
$ hl-stake rank --min-share 5 --sort share
Hyperliquid Validator Ranking (mainnet) | HYPE $65.947 | 27/35 active | Total Staked: 437.77M HYPE ($28.87B)
Period: month | Sorted by: share | Active only | Stake share >= 5.00% | Matched: 7

 #  Validator                 Stake (HYPE)   Share    Comm  Gross APR   Net APR   Net APY   Uptime  Status
----------------------------------------------------------------------------------------------------------
 1  Hyper Foundation 2              54.14M   12.4%    3.0%      2.24%     2.17%     2.20%   99.97%  active
 2  Hyper Foundation 1              52.24M   11.9%    3.0%      2.24%     2.17%     2.20%   99.98%  active
 3  Hyper Foundation 3              51.55M   11.8%    3.0%      2.24%     2.17%     2.20%   99.97%  active
 4  Hyperliquid Strategies x        38.25M    8.7%    2.0%      2.24%     2.20%     2.22%  100.00%  active
 5  Hyper Foundation 4              34.60M    7.9%    3.0%      2.24%     2.17%     2.20%   99.97%  active
 6  Anchorage By Figment            26.85M    6.1%    5.0%      2.24%     2.13%     2.15%  100.00%  active
 7  Hypurrscanning                  23.31M    5.3%    1.0%      2.24%     2.22%     2.24%  100.00%  active
```

```text
$ hl-stake audit --addresses 0xa82fe73bbd768bc15d1ef2f6142a21ff8bd762ad,0x420a4ed7b6bb361da586868adec2f2bb9ab75e66,0xe3dde57073a6d04373ff6d30784f6c84b92e626b,0xabcdeff4b3727b83a23697500eef089020df2cd2
Hyperliquid Staking Audit (mainnet) | 4 wallets | HYPE $65.947 | Period: month
Combined: 124,647.7993 HYPE ($8.22M) | Delegated: 122,957.2855 | Undelegated: 1,134.6231 | Pending Withdrawals: 555.8907
Weighted APR: 2.00% | Est. Annual: 2,455.53 HYPE ($161.9K)

Wallet               Delegated     Undeleg.      Pending  Est. Fee Tier   Active Disc.     APR  Next Tier           
--------------------------------------------------------------------------------------------------------------------
0xa82f...62ad        92,341.11         0.00         0.00  Gold 20%                 20%   2.17%  Platinum in 7.7K HYPE
0x420a...5e66        10,092.88       244.52       555.89  Gold 20%                 20%   2.13%  Platinum in 89.7K HYPE
0xe3dd...626b        10,000.00         0.10         0.00  Gold 20%                  0%   0.00%  Platinum in 90.0K HYPE (staking user linked to 0x03e2...7c89)
0xabcd...2cd2        10,523.30       890.00         0.00  Gold 20%                 20%   2.22%  Platinum in 88.6K HYPE

Validator concentration: 4 validators | Top: Hyper Foundation 2 75.1% | Top 3: 91.9% | Herfindahl index: 0.5847

Validator                 Delegated (HYPE)   Share  Wallets
-----------------------------------------------------------
Hyper Foundation 2               92,341.11   75.1%        1
Hypurrscanning                   10,523.30    8.6%        1
Anchorage By Figment             10,092.88    8.2%        1
Falcon Capital                   10,000.00    8.1%        1

Fee tiers are estimated from each wallet's delegated plus undelegated HYPE. Active Disc. is the staking discount reported for the account.
```

```text
$ hl-stake rank --max-commission 2 --min-uptime 99.95 --limit 6 --out validators-ranked.csv
Exported 6 validator rows to validators-ranked.csv (csv)
$ cat validators-ranked.csv
rank,name,validator,status,stake_hype,stake_usd,stake_share_pct,commission_pct,gross_apr_pct,net_apr_pct,net_apy_pct,uptime_pct,period,network
1,infinitefield.xyz,0xa23b4556090260828ff3f939d2dbdd4f318b5f1f,active,16925481.635,1116176274.64,3.8663,0,2.2414,2.2414,2.2666,100,month,mainnet
2,CMI,0x4e256d24da830290d10f425b44f3e9439394385a,active,9340608.895,615980464.49,2.1337,0,2.2414,2.2414,2.2666,100,month,mainnet
3,HyperStake,0x8b8c3966870321866e7b7091c382308a6a97e9b1,active,6179610.5135,407523684.73,1.4116,0,2.2414,2.2414,2.2666,100,month,mainnet
```

```text
$ hl-stake audit --addresses 0xa82fe73bbd768bc15d1ef2f6142a21ff8bd762ad,0x420a4ed7b6bb361da586868adec2f2bb9ab75e66,0xe3dde57073a6d04373ff6d30784f6c84b92e626b,0xabcdeff4b3727b83a23697500eef089020df2cd2 --out staking-audit.jsonl
Exported 4 wallet rows to staking-audit.jsonl (jsonl)
$ cat staking-audit.jsonl
{"wallet":"0xa82fe73bbd768bc15d1ef2f6142a21ff8bd762ad","status":"ok","delegated_hype":92341.10853605,"undelegated_hype":0,"pending_withdrawal_hype":0,"pending_withdrawals":0,"total_staking_hype":92341.10853605,"total_staking_usd":6089572.91,"staked_for_discount_hype":92341.10853605,"estimated_fee_tier":"Gold","estimated_fee_discount_pct":20,"active_fee_discount_pct":20,"next_tier":"Platinum","hype_to_next_tier":7658.89146396,"weighted_apr_pct":2.1736,"estimated_annual_hype":2007.11132048,"validator_count":1,"top_validator":"Hyper Foundation 2","top_validator_share_pct":100,"linked_staking_user":"","linked_trading_user":""}
{"wallet":"0x420a4ed7b6bb361da586868adec2f2bb9ab75e66","status":"ok","delegated_hype":10092.87873375,"undelegated_hype":244.52311835,"pending_withdrawal_hype":555.89074656,"pending_withdrawals":3,"total_staking_hype":10893.29259866,"total_staking_usd":718374.52,"staked_for_discount_hype":10337.4018521,"estimated_fee_tier":"Gold","estimated_fee_discount_pct":20,"active_fee_discount_pct":20,"next_tier":"Platinum","hype_to_next_tier":89662.59814791,"weighted_apr_pct":2.1293,"estimated_annual_hype":214.90865194,"validator_count":1,"top_validator":"Anchorage By Figment","top_validator_share_pct":100,"linked_staking_user":"","linked_trading_user":""}
{"wallet":"0xe3dde57073a6d04373ff6d30784f6c84b92e626b","status":"ok","delegated_hype":10000,"undelegated_hype":0.1,"pending_withdrawal_hype":0,"pending_withdrawals":0,"total_staking_hype":10000.1,"total_staking_usd":659471.59,"staked_for_discount_hype":10000.1,"estimated_fee_tier":"Gold","estimated_fee_discount_pct":20,"active_fee_discount_pct":0,"next_tier":"Platinum","hype_to_next_tier":89999.90000001,"weighted_apr_pct":0,"estimated_annual_hype":0,"validator_count":1,"top_validator":"Falcon Capital","top_validator_share_pct":100,"linked_staking_user":"","linked_trading_user":"0x03e20e0b1c71dafdd9ccb826b4a3744d2df17c89"}
{"wallet":"0xabcdeff4b3727b83a23697500eef089020df2cd2","status":"ok","delegated_hype":10523.2982091,"undelegated_hype":890,"pending_withdrawal_hype":0,"pending_withdrawals":0,"total_staking_hype":11413.2982091,"total_staking_usd":752667.07,"staked_for_discount_hype":11413.2982091,"estimated_fee_tier":"Gold","estimated_fee_discount_pct":20,"active_fee_discount_pct":20,"next_tier":"Platinum","hype_to_next_tier":88586.70179091,"weighted_apr_pct":2.219,"estimated_annual_hype":233.50829463,"validator_count":1,"top_validator":"Hypurrscanning","top_validator_share_pct":100,"linked_staking_user":"","linked_trading_user":""}
```


```text
$ hl-stake validators --sort apr --limit 5
Hyperliquid Validators (mainnet) | HYPE $67.081 | 27/35 active | Total Staked: 438.57M HYPE ($29.42B)
Period: month | Sorted by: apr

 #  Validator                 Stake (HYPE)   Share     APR     APY    Comm   Uptime  Status
-----------------------------------------------------------------------------------------------
 1  infinitefield.xyz               17.10M    3.9%   2.24%   2.26%    0.0%  100.00%  active
 2  CMI                              9.33M    2.1%   2.24%   2.26%    0.0%  100.00%  active
 3  HyperStake                       6.39M    1.5%   2.24%   2.26%    0.0%  100.00%  active
 4  Flowdex                          2.69M    0.6%   2.24%   2.26%    0.0%  100.00%  active
 5  Hypurrscanning                  23.30M    5.3%   2.22%   2.24%    1.0%  100.00%  active
```

```text
$ hl-stake yield --amount 1000
Hyperliquid Staking Yield Estimate (mainnet) | Period: month
Validator:  infinitefield.xyz (0xa23b4556090260828ff3f939d2dbdd4f318b5f1f)
Principal:  1,000.00 HYPE ($67.1K) | Commission: 0.00%
Rates:      APR 2.239% | Daily-compounded APY 2.265%

Horizon                    HYPE Reward       USD Value
------------------------------------------------------
Daily (simple)                  0.0614           $4.12
Monthly (simple)                1.8661         $125.18
Annual (simple APR)            22.3936           $1.5K
Annual (daily APY)             22.6455           $1.5K
```

## Write commands (dry-run by default)

Write commands convert decimal HYPE amounts to exact integer `1e-8` `wei` units and resolve validator names before signing. Without `--live`, they print a preview and send nothing.

```bash
# Preview delegating 25.5 HYPE (dry run)
node dist/cli.js delegate --validator "Hyper Foundation 2" --amount 25.5

# Broadcast a testnet deposit into staking
HL_PRIVATE_KEY=0x... node dist/cli.js deposit --amount 10 --testnet --live

# Broadcast a testnet delegation
HL_PRIVATE_KEY=0x... node dist/cli.js delegate --validator "Test" --amount 10 --testnet --live

# Preview undelegating or withdrawing back to spot (7-day unstaking queue)
node dist/cli.js undelegate --validator "Hyper Foundation 2" --amount 25.5
node dist/cli.js withdraw --amount 25.5
```

## Library usage

Import the typed helpers directly in Node.js or TypeScript:

```ts
import {
  calculateYieldProjection,
  getValidatorsReport,
  getWalletStakingStatus,
  getValidatorRankReport,
  auditStakingWallets
} from 'hyperliquid-staking-cli';

const validators = await getValidatorsReport({ sortBy: 'apr', period: 'month', limit: 5 });
const status = await getWalletStakingStatus('0xa82fe73bbd768bc15d1ef2f6142a21ff8bd762ad');
const projection = await calculateYieldProjection(1000, { period: 'month' });

const screened = await getValidatorRankReport({ sortBy: 'net-apr', filters: { maxCommissionPct: 2, minUptimePct: 99.95 } });
const audit = await auditStakingWallets(['0xa82fe73bbd768bc15d1ef2f6142a21ff8bd762ad', '0x420a4ed7b6bb361da586868adec2f2bb9ab75e66']);

console.log(validators.validators[0].name, status.weightedAprPct, projection.apyPct);
console.log(screened.validators[0].name, screened.validators[0].netAprPct, audit.totals.delegatedHype, audit.concentration.topValidator);
```

## Command reference

| Command | Flags | SDK method |
|---|---|---|
| `validators` | `--sort stake\|apr\|commission\|uptime`, `--period day\|week\|month`, `--limit`, `--all`, `--testnet`, `--json` | `getValidatorSummaries` |
| `rank` | `--sort net-apr\|apr\|commission\|uptime\|stake\|share`, `--max-commission`, `--min-uptime`, `--min-share`, `--active-only`, `--all`, `--limit`, `--period`, `--out`, `--format csv\|json\|jsonl`, `--testnet`, `--json` | `getValidatorSummaries` |
| `audit` | `<wallet-0x> ...`, `--addresses 0x...,0x...`, `--period`, `--out`, `--format csv\|json\|jsonl`, `--testnet`, `--json` | `getStakingSummary`, `getStakingDelegations`, `getUserFees` |
| `validator <query>` | `--period day\|week\|month`, `--testnet`, `--json` | `getValidatorSummaries` |
| `status <wallet>` | `--period day\|week\|month`, `--testnet`, `--json` | `getStakingSummary`, `getStakingDelegations` |
| `rewards <wallet>` | `--limit`, `--days`, `--csv <file>`, `--testnet`, `--json` | `getStakingRewards` |
| `rewards-report <wallet> ...` | `--addresses`, `--wallets-file`, `--group-by`, `--from`, `--to`, `--source`, `--fill-gaps`, `--out`, `--format`, `--testnet`, `--json` | `getStakingRewards`, `getAllMids` |
| `history <wallet>` | `--limit`, `--testnet`, `--json` | `getStakingHistory` |
| `yield` | `--amount <hype>`, `--validator <query>`, `--period`, `--testnet`, `--json` | `getValidatorSummaries` |
| `votes` | `--testnet`, `--json` | `getValidatorL1Votes` |
| `deposit` | `--amount <hype>`, `--live`, `--testnet`, `--json` | `depositIntoStaking` |
| `withdraw` | `--amount <hype>`, `--live`, `--testnet`, `--json` | `withdrawFromStaking` |
| `delegate` | `--validator <query>`, `--amount <hype>`, `--live`, `--testnet`, `--json` | `delegateOrUndelegateStake` |
| `undelegate` | `--validator <query>`, `--amount <hype>`, `--live`, `--testnet`, `--json` | `delegateOrUndelegateStake` |

## Frequently raised questions

**Do read commands require a private key or API key?**
No. Validator rankings, validator screening, multi-wallet staking audits, wallet delegation status, staking reward history, yield estimates, and L1 governance votes all read public Hyperliquid endpoints.

**How are HYPE staking amounts converted to `wei`?**
Hyperliquid staking actions use 8 decimal places (`1 HYPE = 100,000,000 wei`). `hypeToWei()` parses decimal strings with `BigInt` so amounts are never rounded by binary floating-point arithmetic.

**How long do delegations and withdrawals lock?**
Delegating HYPE to a validator locks for 1 day on that validator. Withdrawing undelegated HYPE back to spot via `withdraw` enters a 7-day unstaking queue.

## Resources

- [Hyperliquid TypeScript SDK docs](https://docs.siebly.com/hyperliquid/)
- [`@siebly/hyperliquid-api` on npm](https://www.npmjs.com/package/@siebly/hyperliquid-api)
- [Siebly SDKs](https://siebly.com)

## Licence

MIT
