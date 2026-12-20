export type StatsPeriod = 'day' | 'week' | 'month';
export type ValidatorSortField = 'stake' | 'apr' | 'commission' | 'uptime';

export interface NetworkOptions {
  testnet?: boolean;
  privateKey?: string;
}

export interface ValidatorPeriodMetrics {
  predictedApr: number;
  uptimeFraction: number;
  nSamples: number;
}

export interface RankedValidator {
  rank: number;
  name: string;
  validator: string;
  signer: string;
  description: string;
  isActive: boolean;
  isJailed: boolean;
  unjailableAfter: number | null;
  nRecentBlocks: number;
  stakeWei: number;
  stakeHype: number;
  stakeUsd: number;
  stakeSharePct: number;
  commissionPct: number;
  aprPct: number;
  apyPct: number;
  uptimePct: number;
  stats: Record<StatsPeriod, ValidatorPeriodMetrics>;
}

export interface ValidatorsReport {
  network: 'mainnet' | 'testnet';
  hypePriceUsd: number;
  totalValidators: number;
  activeValidators: number;
  jailedValidators: number;
  totalStakedHype: number;
  totalStakedUsd: number;
  period: StatsPeriod;
  sortBy: ValidatorSortField;
  validators: RankedValidator[];
}

export interface WalletDelegationRow {
  validator: string;
  validatorName: string;
  amountHype: number;
  amountUsd: number;
  sharePct: number;
  lockedUntilTimestamp: number;
  isLocked: boolean;
  validatorAprPct: number;
  validatorCommissionPct: number;
  estimatedAnnualHype: number;
}

export interface WalletStakingStatus {
  network: 'mainnet' | 'testnet';
  wallet: string;
  hypePriceUsd: number;
  delegatedHype: number;
  delegatedUsd: number;
  undelegatedHype: number;
  undelegatedUsd: number;
  pendingWithdrawalHype: number;
  pendingWithdrawalUsd: number;
  nPendingWithdrawals: number;
  totalStakingHype: number;
  totalStakingUsd: number;
  weightedAprPct: number;
  estimatedDailyHype: number;
  estimatedAnnualHype: number;
  estimatedAnnualUsd: number;
  delegations: WalletDelegationRow[];
}

export interface RewardEntry {
  time: number;
  isoTime: string;
  source: string;
  amountHype: number;
  amountUsd: number;
}

export interface WalletRewardsReport {
  network: 'mainnet' | 'testnet';
  wallet: string;
  hypePriceUsd: number;
  totalEntries: number;
  totalHype: number;
  totalUsd: number;
  delegationHype: number;
  commissionHype: number;
  last7dHype: number;
  last30dHype: number;
  averageDailyHype: number;
  recent: RewardEntry[];
}

export interface HistoryRow {
  time: number;
  isoTime: string;
  action: 'deposit' | 'delegate' | 'undelegate' | 'withdrawal';
  amountHype: number;
  validator?: string;
  validatorName?: string;
  phase?: string;
  hash: string;
}

export interface WalletHistoryReport {
  network: 'mainnet' | 'testnet';
  wallet: string;
  totalEntries: number;
  entries: HistoryRow[];
}

export interface YieldProjection {
  network: 'mainnet' | 'testnet';
  hypePriceUsd: number;
  principalHype: number;
  principalUsd: number;
  validatorName: string;
  validator: string;
  commissionPct: number;
  period: StatsPeriod;
  aprPct: number;
  apyPct: number;
  dailyHype: number;
  dailyUsd: number;
  monthlyHype: number;
  monthlyUsd: number;
  annualSimpleHype: number;
  annualSimpleUsd: number;
  annualCompoundedHype: number;
  annualCompoundedUsd: number;
}

export interface GovernanceVoteRow {
  expireTime: number;
  expireIso: string;
  quorumReached: boolean;
  voteCount: number;
  actionSummary: string;
  voters: string[];
}

export interface StakingActionPreview {
  mode: 'dry-run' | 'live';
  network: 'mainnet' | 'testnet';
  action: 'deposit' | 'withdraw' | 'delegate' | 'undelegate';
  amountHype: number;
  amountWei: number;
  validator?: string;
  validatorName?: string;
  note: string;
  response?: unknown;
}
