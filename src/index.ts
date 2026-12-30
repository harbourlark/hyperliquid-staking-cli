export {
  calculateYieldProjection,
  createRestClient,
  executeStakingAction,
  getGovernanceVotes,
  getValidatorProfile,
  getValidatorsReport,
  getWalletHistoryReport,
  getWalletRewardsReport,
  getWalletStakingStatus
} from './client.js';

export {
  aprToApyPct,
  extractPeriodStats,
  findValidator,
  HYPE_DECIMALS,
  HYPE_WEI_FACTOR,
  hypeToWei,
  isEthAddress,
  rankValidators,
  weiToHype
} from './math.js';

export {
  fmtCompactHype,
  fmtHype,
  fmtPct,
  fmtUsd,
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

export { auditStakingWallets, getValidatorRankReport } from './audit.js';

export {
  aggregateAudit,
  auditExportRows,
  buildFeeDiscountTiers,
  classifyFeeDiscount,
  grossAprPct,
  parseAddressList,
  parseRankSort,
  rankExportRows,
  resolveExportFormat,
  screenValidators,
  serialiseExport,
  tierName,
  toCsv,
  toJsonl
} from './screening.js';

export { formatAuditReport, formatRankReport } from './screening-format.js';

export type {
  AuditReport,
  AuditValidatorRow,
  AuditWalletRow,
  ExportFormat,
  FeeDiscountTier,
  RankFilters,
  RankReport,
  RankSortField,
  ScreenedValidator,

  GovernanceVoteRow,
  HistoryRow,
  NetworkOptions,
  RankedValidator,
  RewardEntry,
  StakingActionPreview,
  StatsPeriod,
  ValidatorPeriodMetrics,
  ValidatorSortField,
  ValidatorsReport,
  WalletDelegationRow,
  WalletHistoryReport,
  WalletRewardsReport,
  WalletStakingStatus,
  YieldProjection
} from './types.js';

export * from './monitor.js';

export * from './rewards-report.js';
