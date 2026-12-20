import type {
  GovernanceVoteRow,
  RankedValidator,
  RewardEntry,
  StakingActionPreview,
  ValidatorsReport,
  WalletHistoryReport,
  WalletRewardsReport,
  WalletStakingStatus,
  YieldProjection
} from './types.js';

function padRight(str: string, len: number): string {
  return str.length >= len ? str.slice(0, len) : str + ' '.repeat(len - str.length);
}

function padLeft(str: string, len: number): string {
  return str.length >= len ? str.slice(0, len) : ' '.repeat(len - str.length) + str;
}

export function fmtHype(n: number, decimals = 2): string {
  return n.toLocaleString('en-GB', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });
}

export function fmtCompactHype(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toFixed(2);
}

export function fmtUsd(n: number): string {
  if (n >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return `$${n.toFixed(2)}`;
}

export function fmtPct(n: number, decimals = 2): string {
  return `${n.toFixed(decimals)}%`;
}

export function formatValidatorsTable(report: ValidatorsReport): string {
  const lines: string[] = [];
  lines.push(
    `Hyperliquid Validators (${report.network}) | HYPE ${report.hypePriceUsd > 0 ? `$${report.hypePriceUsd.toFixed(3)}` : 'n/a'} | ` +
      `${report.activeValidators}/${report.totalValidators} active | Total Staked: ${fmtCompactHype(report.totalStakedHype)} HYPE (${fmtUsd(report.totalStakedUsd)})`
  );
  lines.push(`Period: ${report.period} | Sorted by: ${report.sortBy}`);
  lines.push('');

  const header =
    `${padLeft('#', 2)}  ${padRight('Validator', 24)}  ${padLeft('Stake (HYPE)', 12)}  ${padLeft('Share', 6)}  ` +
    `${padLeft('APR', 6)}  ${padLeft('APY', 6)}  ${padLeft('Comm', 6)}  ${padLeft('Uptime', 7)}  Status`;
  lines.push(header);
  lines.push('-'.repeat(header.length + 4));

  for (const v of report.validators) {
    const status = v.isJailed ? 'jailed' : v.isActive ? 'active' : 'inactive';
    lines.push(
      `${padLeft(String(v.rank), 2)}  ${padRight(v.name, 24)}  ${padLeft(fmtCompactHype(v.stakeHype), 12)}  ` +
        `${padLeft(fmtPct(v.stakeSharePct, 1), 6)}  ${padLeft(fmtPct(v.aprPct, 2), 6)}  ` +
        `${padLeft(fmtPct(v.apyPct, 2), 6)}  ${padLeft(fmtPct(v.commissionPct, 1), 6)}  ` +
        `${padLeft(fmtPct(v.uptimePct, 2), 7)}  ${status}`
    );
  }
  return lines.join('\n');
}

export function formatValidatorProfile(
  network: 'mainnet' | 'testnet',
  hypePriceUsd: number,
  v: RankedValidator
): string {
  const lines: string[] = [];
  const status = v.isJailed ? 'jailed' : v.isActive ? 'active' : 'inactive';
  lines.push(`Validator: ${v.name} (${network}, ${status})`);
  lines.push(`Address:   ${v.validator}`);
  lines.push(`Signer:    ${v.signer}`);
  if (v.description) lines.push(`About:     ${v.description}`);
  lines.push(
    `Stake:     ${fmtHype(v.stakeHype, 2)} HYPE (${fmtUsd(v.stakeUsd)}, ${fmtPct(v.stakeSharePct, 2)} of network)`
  );
  lines.push(`Commission:${padLeft(fmtPct(v.commissionPct, 2), 8)} | Recent blocks: ${v.nRecentBlocks} | HYPE: ${hypePriceUsd > 0 ? `$${hypePriceUsd.toFixed(3)}` : 'n/a'}`);
  lines.push('');
  lines.push('Period    Predicted APR    Uptime     Samples');
  lines.push('---------------------------------------------');
  for (const period of ['day', 'week', 'month'] as const) {
    const s = v.stats[period];
    lines.push(
      `${padRight(period, 8)}  ${padLeft(fmtPct(s.predictedApr * 100, 3), 13)}  ${padLeft(fmtPct(s.uptimeFraction * 100, 3), 8)}  ${padLeft(String(s.nSamples), 9)}`
    );
  }
  return lines.join('\n');
}

export function formatWalletStatus(status: WalletStakingStatus): string {
  const lines: string[] = [];
  lines.push(`Hyperliquid Staking Status (${status.network}) | Wallet: ${status.wallet}`);
  lines.push(
    `Total Staking: ${fmtHype(status.totalStakingHype, 4)} HYPE (${fmtUsd(status.totalStakingUsd)}) | ` +
      `Delegated: ${fmtHype(status.delegatedHype, 4)} | Undelegated: ${fmtHype(status.undelegatedHype, 4)} | ` +
      `Pending Withdrawals: ${fmtHype(status.pendingWithdrawalHype, 4)} (${status.nPendingWithdrawals})`
  );
  lines.push(
    `Weighted APR: ${fmtPct(status.weightedAprPct, 2)} | Est. Daily: ${fmtHype(status.estimatedDailyHype, 4)} HYPE | ` +
      `Est. Annual: ${fmtHype(status.estimatedAnnualHype, 2)} HYPE (${fmtUsd(status.estimatedAnnualUsd)})`
  );
  lines.push('');

  if (status.delegations.length === 0) {
    lines.push('No active validator delegations found for this wallet.');
    return lines.join('\n');
  }

  const header =
    `${padRight('Validator', 24)}  ${padLeft('Amount (HYPE)', 14)}  ${padLeft('Share', 6)}  ` +
    `${padLeft('APR', 6)}  ${padLeft('Est/Yr', 10)}  Lock Status`;
  lines.push(header);
  lines.push('-'.repeat(header.length + 6));
  for (const d of status.delegations) {
    const lockLabel = d.isLocked
      ? `Locked until ${new Date(d.lockedUntilTimestamp).toISOString().slice(0, 16)}Z`
      : 'Unlocked';
    lines.push(
      `${padRight(d.validatorName, 24)}  ${padLeft(fmtHype(d.amountHype, 4), 14)}  ${padLeft(fmtPct(d.sharePct, 1), 6)}  ` +
        `${padLeft(fmtPct(d.validatorAprPct, 2), 6)}  ${padLeft(fmtHype(d.estimatedAnnualHype, 2), 10)}  ${lockLabel}`
    );
  }
  return lines.join('\n');
}

export function formatRewardsReport(report: WalletRewardsReport): string {
  const lines: string[] = [];
  lines.push(`Hyperliquid Staking Rewards (${report.network}) | Wallet: ${report.wallet}`);
  lines.push(
    `Total (${report.totalEntries} payouts): ${fmtHype(report.totalHype, 4)} HYPE (${fmtUsd(report.totalUsd)}) | ` +
      `Delegation: ${fmtHype(report.delegationHype, 4)} | Commission: ${fmtHype(report.commissionHype, 4)}`
  );
  lines.push(
    `Last 7d: ${fmtHype(report.last7dHype, 4)} HYPE | Last 30d: ${fmtHype(report.last30dHype, 4)} HYPE | ` +
      `Avg/Day: ${fmtHype(report.averageDailyHype, 4)} HYPE`
  );
  lines.push('');

  if (report.recent.length === 0) {
    lines.push('No staking rewards found for this wallet.');
    return lines.join('\n');
  }

  const header = `${padRight('Timestamp (UTC)', 20)}  ${padRight('Source', 12)}  ${padLeft('Reward (HYPE)', 14)}  ${padLeft('Value (USD)', 12)}`;
  lines.push(header);
  lines.push('-'.repeat(header.length));
  for (const r of report.recent) {
    lines.push(
      `${padRight(r.isoTime.slice(0, 19).replace('T', ' '), 20)}  ${padRight(r.source, 12)}  ` +
        `${padLeft(fmtHype(r.amountHype, 6), 14)}  ${padLeft(fmtUsd(r.amountUsd), 12)}`
    );
  }
  return lines.join('\n');
}

export function rewardsToCsv(entries: RewardEntry[]): string {
  const rows = ['timestamp_ms,iso_utc,source,amount_hype,amount_usd'];
  for (const e of entries) {
    rows.push(`${e.time},${e.isoTime},${e.source},${e.amountHype.toFixed(8)},${e.amountUsd.toFixed(4)}`);
  }
  return rows.join('\n') + '\n';
}

export function formatHistoryReport(report: WalletHistoryReport): string {
  const lines: string[] = [];
  lines.push(`Hyperliquid Staking History (${report.network}) | Wallet: ${report.wallet} (${report.totalEntries} events)`);
  lines.push('');

  if (report.entries.length === 0) {
    lines.push('No staking history found for this wallet.');
    return lines.join('\n');
  }

  const header = `${padRight('Timestamp (UTC)', 20)}  ${padRight('Action', 11)}  ${padLeft('Amount (HYPE)', 14)}  ${padRight('Validator / Phase', 24)}  Tx Hash`;
  lines.push(header);
  lines.push('-'.repeat(header.length + 10));
  for (const e of report.entries) {
    const detail = e.validatorName ?? e.phase ?? '-';
    lines.push(
      `${padRight(e.isoTime.slice(0, 19).replace('T', ' '), 20)}  ${padRight(e.action, 11)}  ` +
        `${padLeft(fmtHype(e.amountHype, 4), 14)}  ${padRight(detail, 24)}  ${e.hash.slice(0, 14)}...`
    );
  }
  return lines.join('\n');
}

export function formatYieldProjection(y: YieldProjection): string {
  const lines: string[] = [];
  lines.push(`Hyperliquid Staking Yield Estimate (${y.network}) | Period: ${y.period}`);
  lines.push(`Validator:  ${y.validatorName} (${y.validator})`);
  lines.push(`Principal:  ${fmtHype(y.principalHype, 2)} HYPE (${fmtUsd(y.principalUsd)}) | Commission: ${fmtPct(y.commissionPct, 2)}`);
  lines.push(`Rates:      APR ${fmtPct(y.aprPct, 3)} | Daily-compounded APY ${fmtPct(y.apyPct, 3)}`);
  lines.push('');
  lines.push('Horizon                    HYPE Reward       USD Value');
  lines.push('------------------------------------------------------');
  lines.push(`Daily (simple)        ${padLeft(fmtHype(y.dailyHype, 4), 16)}  ${padLeft(fmtUsd(y.dailyUsd), 14)}`);
  lines.push(`Monthly (simple)      ${padLeft(fmtHype(y.monthlyHype, 4), 16)}  ${padLeft(fmtUsd(y.monthlyUsd), 14)}`);
  lines.push(`Annual (simple APR)   ${padLeft(fmtHype(y.annualSimpleHype, 4), 16)}  ${padLeft(fmtUsd(y.annualSimpleUsd), 14)}`);
  lines.push(`Annual (daily APY)    ${padLeft(fmtHype(y.annualCompoundedHype, 4), 16)}  ${padLeft(fmtUsd(y.annualCompoundedUsd), 14)}`);
  return lines.join('\n');
}

export function formatVotes(network: 'mainnet' | 'testnet', votes: GovernanceVoteRow[]): string {
  const lines: string[] = [];
  lines.push(`Hyperliquid Validator L1 Governance Votes (${network}): ${votes.length} active`);
  lines.push('');
  if (votes.length === 0) {
    lines.push('No active L1 validator votes.');
    return lines.join('\n');
  }
  for (const v of votes) {
    lines.push(`- Action: ${v.actionSummary}`);
    lines.push(`  Quorum: ${v.quorumReached ? 'reached' : 'pending'} | Votes: ${v.voteCount} | Expires: ${v.expireIso}`);
  }
  return lines.join('\n');
}

export function formatActionPreview(preview: StakingActionPreview): string {
  const lines: string[] = [];
  lines.push(`[${preview.mode.toUpperCase()}] ${preview.action} on Hyperliquid ${preview.network}`);
  lines.push(`Amount:    ${fmtHype(preview.amountHype, 8)} HYPE (${preview.amountWei} wei)`);
  if (preview.validator) {
    lines.push(`Validator: ${preview.validatorName ?? ''} (${preview.validator})`);
  }
  lines.push(`Note:      ${preview.note}`);
  if (preview.response !== undefined) {
    lines.push(`Response:  ${JSON.stringify(preview.response)}`);
  }
  return lines.join('\n');
}
