import type { AuditReport, RankReport } from './types.js';
import { fmtCompactHype, fmtHype, fmtPct, fmtUsd } from './format.js';

function padRight(str: string, len: number): string {
  return str.length >= len ? str.slice(0, len) : str + ' '.repeat(len - str.length);
}

function padLeft(str: string, len: number): string {
  return str.length >= len ? str.slice(0, len) : ' '.repeat(len - str.length) + str;
}

function shortAddr(addr: string): string {
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

export function formatRankReport(report: RankReport): string {
  const lines: string[] = [];
  lines.push(
    `Hyperliquid Validator Ranking (${report.network}) | HYPE ${report.hypePriceUsd > 0 ? `$${report.hypePriceUsd.toFixed(3)}` : 'n/a'} | ` +
      `${report.activeValidators}/${report.totalValidators} active | Total Staked: ${fmtCompactHype(report.totalStakedHype)} HYPE (${fmtUsd(report.totalStakedUsd)})`
  );
  const f = report.filters;
  const parts = [
    `Period: ${report.period}`,
    `Sorted by: ${report.sortBy}`,
    f.activeOnly ? 'Active only' : 'All validators',
    f.maxCommissionPct !== null ? `Commission <= ${fmtPct(f.maxCommissionPct, 2)}` : null,
    f.minUptimePct !== null ? `Uptime >= ${fmtPct(f.minUptimePct, 2)}` : null,
    f.minSharePct !== null ? `Stake share >= ${fmtPct(f.minSharePct, 2)}` : null,
    `Matched: ${report.matchedValidators}`
  ].filter((p): p is string => p !== null);
  lines.push(parts.join(' | '));
  lines.push('');

  if (report.validators.length === 0) {
    lines.push('No validators matched these filters.');
    return lines.join('\n');
  }

  const header =
    `${padLeft('#', 2)}  ${padRight('Validator', 24)}  ${padLeft('Stake (HYPE)', 12)}  ${padLeft('Share', 6)}  ` +
    `${padLeft('Comm', 6)}  ${padLeft('Gross APR', 9)}  ${padLeft('Net APR', 8)}  ${padLeft('Net APY', 8)}  ${padLeft('Uptime', 7)}  Status`;
  lines.push(header);
  lines.push('-'.repeat(header.length));

  for (const v of report.validators) {
    const status = v.isJailed ? 'jailed' : v.isActive ? 'active' : 'inactive';
    lines.push(
      `${padLeft(String(v.rank), 2)}  ${padRight(v.name, 24)}  ${padLeft(fmtCompactHype(v.stakeHype), 12)}  ` +
        `${padLeft(fmtPct(v.stakeSharePct, 1), 6)}  ${padLeft(fmtPct(v.commissionPct, 1), 6)}  ` +
        `${padLeft(fmtPct(v.grossAprPct, 2), 9)}  ${padLeft(fmtPct(v.netAprPct, 2), 8)}  ` +
        `${padLeft(fmtPct(v.netApyPct, 2), 8)}  ${padLeft(fmtPct(v.uptimePct, 2), 7)}  ${status}`
    );
  }
  return lines.join('\n');
}

export function formatAuditReport(report: AuditReport): string {
  const lines: string[] = [];
  const t = report.totals;
  lines.push(
    `Hyperliquid Staking Audit (${report.network}) | ${report.walletCount} wallet${report.walletCount === 1 ? '' : 's'} | ` +
      `HYPE ${report.hypePriceUsd > 0 ? `$${report.hypePriceUsd.toFixed(3)}` : 'n/a'} | Period: ${report.period}`
  );
  lines.push(
    `Combined: ${fmtHype(t.totalStakingHype, 4)} HYPE (${fmtUsd(t.totalStakingUsd)}) | Delegated: ${fmtHype(t.delegatedHype, 4)} | ` +
      `Undelegated: ${fmtHype(t.undelegatedHype, 4)} | Pending Withdrawals: ${fmtHype(t.pendingWithdrawalHype, 4)}`
  );
  lines.push(
    `Weighted APR: ${fmtPct(t.weightedAprPct, 2)} | Est. Annual: ${fmtHype(t.estimatedAnnualHype, 2)} HYPE (${fmtUsd(t.estimatedAnnualUsd)})`
  );
  lines.push('');

  const header =
    `${padRight('Wallet', 15)}  ${padLeft('Delegated', 13)}  ${padLeft('Undeleg.', 11)}  ${padLeft('Pending', 11)}  ` +
    `${padRight('Est. Fee Tier', 14)}  ${padLeft('Active Disc.', 12)}  ${padLeft('APR', 6)}  ${padRight('Next Tier', 20)}`;
  lines.push(header);
  lines.push('-'.repeat(header.length));
  for (const w of report.wallets) {
    if (!w.ok) {
      lines.push(`${padRight(shortAddr(w.wallet), 15)}  Lookup failed: ${w.error ?? 'unknown error'}`);
      continue;
    }
    const tier = `${w.estimatedTier} ${fmtPct(w.estimatedDiscountPct, 0)}`;
    const next =
      w.nextTier && w.hypeToNextTier !== null
        ? `${w.nextTier} in ${fmtCompactHype(w.hypeToNextTier)} HYPE`
        : 'top tier';
    lines.push(
      `${padRight(shortAddr(w.wallet), 15)}  ${padLeft(fmtHype(w.delegatedHype, 2), 13)}  ${padLeft(fmtHype(w.undelegatedHype, 2), 11)}  ` +
        `${padLeft(fmtHype(w.pendingWithdrawalHype, 2), 11)}  ${padRight(tier, 14)}  ` +
        `${padLeft(w.activeDiscountPct === null ? 'n/a' : fmtPct(w.activeDiscountPct, 0), 12)}  ` +
        `${padLeft(fmtPct(w.weightedAprPct, 2), 6)}  ${next}${w.linkedStakingUser ? ` (trading user linked to ${shortAddr(w.linkedStakingUser)})` : ''}${w.linkedTradingUser ? ` (staking user linked to ${shortAddr(w.linkedTradingUser)})` : ''}`
    );
  }
  lines.push('');

  const c = report.concentration;
  lines.push(
    `Validator concentration: ${c.validatorCount} validator${c.validatorCount === 1 ? '' : 's'} | ` +
      `Top: ${c.topValidator ?? 'none'} ${fmtPct(c.topValidatorSharePct, 1)} | Top 3: ${fmtPct(c.topThreeSharePct, 1)} | ` +
      `Herfindahl index: ${c.herfindahlIndex.toFixed(4)}`
  );
  if (report.validators.length > 0) {
    lines.push('');
    const vh = `${padRight('Validator', 24)}  ${padLeft('Delegated (HYPE)', 16)}  ${padLeft('Share', 6)}  ${padLeft('Wallets', 7)}`;
    lines.push(vh);
    lines.push('-'.repeat(vh.length));
    for (const v of report.validators) {
      lines.push(
        `${padRight(v.validatorName, 24)}  ${padLeft(fmtHype(v.delegatedHype, 2), 16)}  ${padLeft(fmtPct(v.sharePct, 1), 6)}  ${padLeft(String(v.walletCount), 7)}`
      );
    }
  }
  lines.push('');
  lines.push(
    'Fee tiers are estimated from each wallet\'s delegated plus undelegated HYPE. Active Disc. is the staking discount reported for the account.'
  );
  return lines.join('\n');
}
