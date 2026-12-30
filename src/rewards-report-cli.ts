import { readFileSync, writeFileSync } from 'node:fs';
import {
  REWARD_REPORT_COLUMNS,
  formatCombinedRewards,
  getCombinedRewardsReport,
  parseRewardGrouping
} from './rewards-report.js';
import { resolveExportFormat, serialiseExport } from './screening.js';

export const REWARDS_REPORT_USAGE =
  '  hl-stake rewards-report <wallet-0x> [<wallet-0x> ...] [--addresses 0x...,0x...] [--wallets-file <file>] [--group-by day|week|month|wallet|source] [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--source delegation|commission] [--fill-gaps] [--out <file>] [--format csv|json|jsonl] [--testnet] [--json]';

export async function runRewardsReport(
  positionals: string[],
  flags: Record<string, string | boolean>
): Promise<void> {
  const booleans = ['testnet', 'json', 'fill-gaps'];
  const allowed = new Set([
    ...booleans, 'addresses', 'wallets-file', 'group-by', 'from', 'to', 'source', 'out', 'format'
  ]);
  for (const [key, value] of Object.entries(flags)) {
    if (!allowed.has(key)) throw new Error('--' + key + ' does not apply to rewards-report.');
    if (booleans.includes(key)) {
      if (value !== true && value !== 'true' && value !== 'false') {
        throw new Error('--' + key + ' must be true or false.');
      }
    } else if (typeof value !== 'string' || !value.trim()) {
      throw new Error('--' + key + ' requires a value.');
    }
  }
  const str = (key: string): string | undefined => {
    const value = flags[key];
    return typeof value === 'string' ? value : undefined;
  };
  const bool = (key: string) => flags[key] === true || flags[key] === 'true';
  const outPath = str('out');
  if (flags.format !== undefined && !outPath) throw new Error('--format requires --out <file>.');
  const wallets = [...positionals];
  const addresses = str('addresses');
  if (addresses) wallets.push(...addresses.split(','));
  const walletFile = str('wallets-file');
  if (walletFile) {
    for (const line of readFileSync(walletFile, 'utf8').split(/\r?\n/)) {
      const value = line.split('#')[0].trim();
      if (value) wallets.push(...value.split(/[,\s]+/));
    }
  }
  const format = outPath ? resolveExportFormat(outPath, str('format')) : undefined;
  const report = await getCombinedRewardsReport(wallets, {
    testnet: bool('testnet'),
    groupBy: parseRewardGrouping(str('group-by')),
    from: str('from'),
    to: str('to'),
    source: str('source'),
    fillGaps: bool('fill-gaps')
  });
  if (outPath && format) {
    writeFileSync(
      outPath,
      serialiseExport(format, report.groups.map((row) => ({ ...row })), REWARD_REPORT_COLUMNS, report),
      'utf8'
    );
    console.log('Exported ' + report.groups.length + ' reward groups to ' + outPath + ' (' + format + ')');
    return;
  }
  console.log(bool('json') ? JSON.stringify(report, null, 2) : formatCombinedRewards(report));
}
