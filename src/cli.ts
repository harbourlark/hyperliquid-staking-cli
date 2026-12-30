#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
import { auditStakingWallets, getValidatorRankReport } from './audit.js';
import {
  AUDIT_EXPORT_COLUMNS,
  RANK_EXPORT_COLUMNS,
  auditExportRows,
  parseAddressList,
  parseRankSort,
  rankExportRows,
  resolveExportFormat,
  serialiseExport
} from './screening.js';
import { formatAuditReport, formatRankReport } from './screening-format.js';
import {
  calculateYieldProjection,
  executeStakingAction,
  getGovernanceVotes,
  getValidatorProfile,
  getValidatorsReport,
  getWalletHistoryReport,
  getWalletRewardsReport,
  getWalletStakingStatus
} from './client.js';
import {
  formatActionPreview,
  formatHistoryReport,
  formatRewardsReport,
  formatValidatorProfile,
  formatValidatorsTable,
  formatVotes,
  formatWalletStatus,
  formatYieldProjection,
  rewardsToCsv
} from './format.js';
import type { StatsPeriod, ValidatorSortField } from './types.js';
import { startStakingDashboard, watchStaking } from './monitor.js';
import { REWARDS_REPORT_USAGE, runRewardsReport } from './rewards-report-cli.js';

interface ParsedArgs {
  command: string;
  positionals: string[];
  flags: Record<string, string | boolean>;
}

function parseArgs(argv: string[]): ParsedArgs {
  const args = argv.slice(2);
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      if (eq !== -1) {
        flags[token.slice(2, eq)] = token.slice(eq + 1);
      } else {
        const key = token.slice(2);
        const next = args[i + 1];
        if (next && !next.startsWith('--')) {
          flags[key] = next;
          i += 1;
        } else {
          flags[key] = true;
        }
      }
    } else if (token === '-h') {
      flags.help = true;
    } else {
      positionals.push(token);
    }
  }

  return {
    command: positionals[0] ?? 'help',
    positionals: positionals.slice(1),
    flags
  };
}

function flagStr(flags: Record<string, string | boolean>, key: string): string | undefined {
  const v = flags[key];
  return typeof v === 'string' ? v : undefined;
}

function flagNum(flags: Record<string, string | boolean>, key: string): number | undefined {
  const s = flagStr(flags, key);
  if (s === undefined) return undefined;
  const n = Number(s);
  if (!Number.isFinite(n)) {
    throw new Error(`Invalid numeric value for --${key}: "${s}"`);
  }
  return n;
}

function flagBool(flags: Record<string, string | boolean>, key: string): boolean {
  return flags[key] === true || flags[key] === 'true';
}

function parsePeriod(raw?: string): StatsPeriod {
  if (!raw || raw === 'month') return 'month';
  if (raw === 'day' || raw === 'week') return raw;
  throw new Error(`Invalid --period "${raw}". Use day, week, or month.`);
}

function parseSort(raw?: string): ValidatorSortField {
  if (!raw || raw === 'stake') return 'stake';
  if (raw === 'apr' || raw === 'commission' || raw === 'uptime') return raw;
  throw new Error(`Invalid --sort "${raw}". Use stake, apr, commission, or uptime.`);
}

const HELP_TEXT = `hl-stake - Hyperliquid HYPE staking and validator CLI (powered by @siebly/hyperliquid-api)

Usage:
  hl-stake validators [--sort stake|apr|commission|uptime] [--period day|week|month] [--limit 15] [--all] [--testnet] [--json]
  hl-stake rank [--sort net-apr|apr|commission|uptime|stake|share] [--max-commission <pct>] [--min-uptime <pct>] [--min-share <pct>] [--active-only] [--all] [--limit 15] [--period day|week|month] [--out <file>] [--format csv|json|jsonl] [--testnet] [--json]
  hl-stake audit <wallet-0x> [<wallet-0x> ...] [--addresses 0x...,0x...] [--period day|week|month] [--out <file>] [--format csv|json|jsonl] [--testnet] [--json]
  hl-stake validator <address-or-name> [--period day|week|month] [--testnet] [--json]
  hl-stake status <wallet-0x> [--period day|week|month] [--testnet] [--json]
  hl-stake rewards <wallet-0x> [--limit 15] [--days <n>] [--csv <file>] [--testnet] [--json]
${REWARDS_REPORT_USAGE}
  hl-stake history <wallet-0x> [--limit 20] [--testnet] [--json]
  hl-stake yield --amount <hype> [--validator <address-or-name>] [--period day|week|month] [--testnet] [--json]
  hl-stake watch [wallet-0x ...] [--addresses 0x...,0x...] [--interval 60] [--count <n>] [--out <file.jsonl>] [--warnings-only] [--relevant-only] [--testnet] [--json]
  hl-stake dashboard [wallet-0x ...] [--addresses 0x...,0x...] [--port 3000] [--testnet] [--json]
  hl-stake votes [--testnet] [--json]

Write commands (dry-run by default; pass --live with HL_PRIVATE_KEY to broadcast):
  hl-stake deposit --amount <hype> [--live] [--testnet] [--json]
  hl-stake withdraw --amount <hype> [--live] [--testnet] [--json]
  hl-stake delegate --validator <address-or-name> --amount <hype> [--live] [--testnet] [--json]
  hl-stake undelegate --validator <address-or-name> --amount <hype> [--live] [--testnet] [--json]
`;

async function main(): Promise<void> {
  const { command, positionals, flags } = parseArgs(process.argv);
  if (command === 'help' || flagBool(flags, 'help')) {
    console.log(HELP_TEXT);
    return;
  }

  const testnet = flagBool(flags, 'testnet');
  const json = flagBool(flags, 'json');

  switch (command) {
    case 'validators': {
      const report = await getValidatorsReport({
        testnet,
        period: parsePeriod(flagStr(flags, 'period')),
        sortBy: parseSort(flagStr(flags, 'sort')),
        activeOnly: !flagBool(flags, 'all'),
        limit: flagNum(flags, 'limit') ?? 15
      });
      console.log(json ? JSON.stringify(report, null, 2) : formatValidatorsTable(report));
      return;
    }

    case 'rank': {
      if (flags.format !== undefined && flagStr(flags, 'out') === undefined) {
        throw new Error('--format requires --out <file>.');
      }
      const report = await getValidatorRankReport({
        testnet,
        period: parsePeriod(flagStr(flags, 'period')),
        sortBy: parseRankSort(flagStr(flags, 'sort')),
        filters: {
          maxCommissionPct: flagNum(flags, 'max-commission'),
          minUptimePct: flagNum(flags, 'min-uptime'),
          minSharePct: flagNum(flags, 'min-share'),
          activeOnly: flagBool(flags, 'all') ? false : true,
          limit: flagNum(flags, 'limit') ?? 15
        }
      });
      const outPath = flagStr(flags, 'out');
      if (outPath) {
        const format = resolveExportFormat(outPath, flagStr(flags, 'format'));
        writeFileSync(outPath, serialiseExport(format, rankExportRows(report), RANK_EXPORT_COLUMNS, report), 'utf8');
        console.log(`Exported ${report.validators.length} validator rows to ${outPath} (${format})`);
        return;
      }
      console.log(json ? JSON.stringify(report, null, 2) : formatRankReport(report));
      return;
    }

    case 'audit': {
      if (flags.format !== undefined && flagStr(flags, 'out') === undefined) {
        throw new Error('--format requires --out <file>.');
      }
      const addresses = parseAddressList([...positionals, flagStr(flags, 'addresses'), flagStr(flags, 'wallet')]);
      const report = await auditStakingWallets(addresses, {
        testnet,
        period: parsePeriod(flagStr(flags, 'period'))
      });
      const outPath = flagStr(flags, 'out');
      if (outPath) {
        const format = resolveExportFormat(outPath, flagStr(flags, 'format'));
        writeFileSync(outPath, serialiseExport(format, auditExportRows(report), AUDIT_EXPORT_COLUMNS, report), 'utf8');
        console.log(`Exported ${report.wallets.length} wallet rows to ${outPath} (${format})`);
        return;
      }
      console.log(json ? JSON.stringify(report, null, 2) : formatAuditReport(report));
      return;
    }

    case 'validator': {
      const query = positionals[0] ?? flagStr(flags, 'validator');
      if (!query) throw new Error('Usage: hl-stake validator <address-or-name>');
      const res = await getValidatorProfile(query, {
        testnet,
        period: parsePeriod(flagStr(flags, 'period'))
      });
      console.log(
        json ? JSON.stringify(res, null, 2) : formatValidatorProfile(res.network, res.hypePriceUsd, res.validator)
      );
      return;
    }

    case 'status': {
      const wallet = positionals[0] ?? flagStr(flags, 'wallet');
      if (!wallet) throw new Error('Usage: hl-stake status <wallet-0x>');
      const status = await getWalletStakingStatus(wallet, {
        testnet,
        period: parsePeriod(flagStr(flags, 'period'))
      });
      console.log(json ? JSON.stringify(status, null, 2) : formatWalletStatus(status));
      return;
    }

    case 'rewards': {
      const wallet = positionals[0] ?? flagStr(flags, 'wallet');
      if (!wallet) throw new Error('Usage: hl-stake rewards <wallet-0x>');
      const csvPath = flagStr(flags, 'csv');
      const report = await getWalletRewardsReport(wallet, {
        testnet,
        limit: csvPath ? 0 : (flagNum(flags, 'limit') ?? 15),
        days: flagNum(flags, 'days')
      });
      if (csvPath) {
        writeFileSync(csvPath, rewardsToCsv(report.recent), 'utf8');
        console.log(`Exported ${report.recent.length} staking reward rows to ${csvPath}`);
        return;
      }
      console.log(json ? JSON.stringify(report, null, 2) : formatRewardsReport(report));
      return;
    }

    case 'rewards-report':
      await runRewardsReport(positionals, flags);
      return;

    case 'history': {
      const wallet = positionals[0] ?? flagStr(flags, 'wallet');
      if (!wallet) throw new Error('Usage: hl-stake history <wallet-0x>');
      const report = await getWalletHistoryReport(wallet, {
        testnet,
        limit: flagNum(flags, 'limit') ?? 20
      });
      console.log(json ? JSON.stringify(report, null, 2) : formatHistoryReport(report));
      return;
    }

    case 'yield': {
      const amount = flagNum(flags, 'amount') ?? (positionals[0] ? Number(positionals[0]) : undefined);
      if (!amount || !Number.isFinite(amount)) {
        throw new Error('Usage: hl-stake yield --amount <hype> [--validator <address-or-name>]');
      }
      const projection = await calculateYieldProjection(amount, {
        testnet,
        validatorQuery: flagStr(flags, 'validator'),
        period: parsePeriod(flagStr(flags, 'period'))
      });
      console.log(json ? JSON.stringify(projection, null, 2) : formatYieldProjection(projection));
      return;
    }

    case 'votes': {
      const res = await getGovernanceVotes({ testnet });
      console.log(json ? JSON.stringify(res, null, 2) : formatVotes(res.network, res.votes));
      return;
    }

    case 'deposit':
    case 'withdraw':
    case 'delegate':
    case 'undelegate': {
      const amount = flagStr(flags, 'amount');
      if (!amount) {
        throw new Error(`Usage: hl-stake ${command} --amount <hype> [--validator <address-or-name>] [--live]`);
      }
      const preview = await executeStakingAction({
        action: command,
        amount,
        validatorQuery: flagStr(flags, 'validator'),
        live: flagBool(flags, 'live'),
        testnet
      });
      console.log(json ? JSON.stringify(preview, null, 2) : formatActionPreview(preview));
      return;
    }

    case 'watch':
    case 'dashboard': {
      const allowed = new Set([
        'testnet', 'json', 'addresses',
        ...(command === 'watch'
          ? ['interval', 'count', 'out', 'warnings-only', 'relevant-only']
          : ['port'])
      ]);
      for (const key of Object.keys(flags)) {
        if (!allowed.has(key)) throw new Error('--' + key + ' does not apply to ' + command + '.');
      }
      const wallets = [...positionals];
      if (flags.addresses !== undefined) {
        const raw = flagStr(flags, 'addresses');
        if (!raw) throw new Error('--addresses requires a comma-separated list of wallets.');
        wallets.push(...raw.split(','));
      }
      for (const key of ['interval', 'count', 'port', 'out']) {
        if (flags[key] !== undefined && typeof flags[key] !== 'string') {
          throw new Error('--' + key + ' requires a value.');
        }
      }
      if (command === 'dashboard') {
        const { url } = await startStakingDashboard({
          testnet, wallets, port: flagNum(flags, 'port') ?? 3000
        });
        console.log(json ? JSON.stringify({ url }) : 'Hyperliquid staking dashboard: ' + url);
        return;
      }
      const controller = new AbortController();
      const stop = () => controller.abort();
      process.once('SIGINT', stop);
      process.once('SIGTERM', stop);
      try {
        await watchStaking({
          testnet,
          wallets,
          intervalSeconds: flagNum(flags, 'interval') ?? 60,
          count: flagNum(flags, 'count'),
          out: flagStr(flags, 'out'),
          warningsOnly: flagBool(flags, 'warnings-only'),
          relevantOnly: flagBool(flags, 'relevant-only'),
          signal: controller.signal,
          onEvent(event) {
            if (json) {
              console.log(JSON.stringify(event));
            } else if (event.event === 'initial' && event.snapshot) {
              console.log(event.time + ' Monitoring ' + event.snapshot.validators.length +
                ' validators and ' + event.snapshot.wallets.length + (event.snapshot.wallets.length === 1 ? ' wallet on ' : ' wallets on ') + event.network + '.');
            } else if (event.event === 'error') {
              console.error(event.time + ' Error: ' + event.error);
            } else {
              for (const c of event.changes ?? []) {
                console.log(event.time + ' [' + c.severity + '] ' + c.subject + ': ' + c.message);
              }
            }
          }
        });
      } finally {
        process.removeListener('SIGINT', stop);
        process.removeListener('SIGTERM', stop);
      }
      return;
    }

    default:
      throw new Error(`Unknown command "${command}". Run "hl-stake --help" for usage.`);
  }
}

main().catch((err: unknown) => {
  const msg = err instanceof Error ? err.message : String(err);
  console.error(`Error: ${msg}`);
  process.exitCode = 1;
});
