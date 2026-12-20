# hyperliquid-staking-cli

TypeScript CLI and library for Hyperliquid HYPE staking, validator APR and APY rankings, wallet delegation status, staking reward tracking, L1 governance votes, and dry-run-first staking transactions.

Built on [`@siebly/hyperliquid-api`](https://www.npmjs.com/package/@siebly/hyperliquid-api), the leading community maintained open-source SDK for Hyperliquid. Full method reference lives in the [Hyperliquid SDK documentation](https://docs.siebly.com/hyperliquid/).

![hyperliquid-staking-cli live terminal demo](https://raw.githubusercontent.com/harbourlark/hyperliquid-staking-cli/main/assets/demo.gif)

## What it covers

- **Validator rankings (`validators`, `validator`)**: Rank all Hyperliquid validators by stake, predicted APR, commission, or uptime over 24h, 7d, or 30d windows via `RestClient.getValidatorSummaries()`.
- **Wallet delegation status (`status`)**: Inspect any public `0x...` wallet's delegated HYPE, undelegated balance, pending withdrawals, per-validator lockup timestamps, and weighted APR using `getStakingSummary()` and `getStakingDelegations()`.
- **Staking rewards & CSV export (`rewards`)**: Summarise delegation and commission payouts over 7d, 30d, and all-time windows via `getStakingRewards()`, with optional `--csv` export for accounting records.
- **Staking history (`history`)**: Review spot-to-staking deposits, delegations, undelegations, and withdrawal phases via `getStakingHistory()`.
- **Staking APR and APY calculator (`yield`)**: Project daily, monthly, and annual HYPE and USD returns (simple APR and daily-compounded APY) against live validator rates.
- **Validator L1 governance votes (`votes`)**: List active validator L1 votes and quorum status via `getValidatorL1Votes()`.
- **Dry-run-first staking writes (`deposit`, `withdraw`, `delegate`, `undelegate`)**: Preview exact 8-decimal `wei` payloads first; broadcast only when `--live` and `HL_PRIVATE_KEY` are supplied.

All read commands work without an API key or private key on both mainnet and `--testnet`.

## Quick start

Requires Node.js 20 or later.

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

# Query Hyperliquid testnet validators
node dist/cli.js validators --testnet --limit 10
```

Add `--json` to any command for machine-readable output.

## Example output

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
  getWalletStakingStatus
} from 'hyperliquid-staking-cli';

const validators = await getValidatorsReport({ sortBy: 'apr', period: 'month', limit: 5 });
const status = await getWalletStakingStatus('0xa82fe73bbd768bc15d1ef2f6142a21ff8bd762ad');
const projection = await calculateYieldProjection(1000, { period: 'month' });

console.log(validators.validators[0].name, status.weightedAprPct, projection.apyPct);
```

## Command reference

| Command | Flags | SDK method |
|---|---|---|
| `validators` | `--sort stake\|apr\|commission\|uptime`, `--period day\|week\|month`, `--limit`, `--all`, `--testnet`, `--json` | `getValidatorSummaries` |
| `validator <query>` | `--period day\|week\|month`, `--testnet`, `--json` | `getValidatorSummaries` |
| `status <wallet>` | `--period day\|week\|month`, `--testnet`, `--json` | `getStakingSummary`, `getStakingDelegations` |
| `rewards <wallet>` | `--limit`, `--days`, `--csv <file>`, `--testnet`, `--json` | `getStakingRewards` |
| `history <wallet>` | `--limit`, `--testnet`, `--json` | `getStakingHistory` |
| `yield` | `--amount <hype>`, `--validator <query>`, `--period`, `--testnet`, `--json` | `getValidatorSummaries` |
| `votes` | `--testnet`, `--json` | `getValidatorL1Votes` |
| `deposit` | `--amount <hype>`, `--live`, `--testnet`, `--json` | `depositIntoStaking` |
| `withdraw` | `--amount <hype>`, `--live`, `--testnet`, `--json` | `withdrawFromStaking` |
| `delegate` | `--validator <query>`, `--amount <hype>`, `--live`, `--testnet`, `--json` | `delegateOrUndelegateStake` |
| `undelegate` | `--validator <query>`, `--amount <hype>`, `--live`, `--testnet`, `--json` | `delegateOrUndelegateStake` |

## Frequently raised questions

**Do read commands require a private key or API key?**
No. Validator rankings, wallet delegation status, staking reward history, yield estimates, and L1 governance votes all read public Hyperliquid endpoints.

**How are HYPE staking amounts converted to `wei`?**
Hyperliquid staking actions use 8 decimal places (`1 HYPE = 100,000,000 wei`). `hypeToWei()` parses decimal strings with `BigInt` so amounts are never rounded by binary floating-point arithmetic.

**How long do delegations and withdrawals lock?**
Delegating HYPE to a validator locks for 1 day on that validator. Withdrawing undelegated HYPE back to spot via `withdraw` enters a 7-day unstaking queue.

## Resources

- [Hyperliquid SDK documentation](https://docs.siebly.com/hyperliquid/)
- [`@siebly/hyperliquid-api` on npm](https://www.npmjs.com/package/@siebly/hyperliquid-api)
- [Siebly SDKs](https://siebly.com)

## Licence

MIT
