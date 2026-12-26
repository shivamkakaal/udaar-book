import { diffDays } from './interest/engine';
import { Party, PartyBalanceSummary, Transaction } from '@/store/useUdhaarStore';
import { todayIST } from './format';

export type TrustLabel = 'Trusted' | 'Average' | 'Risky';
export type AgeingBucket = 'current' | '1-15' | '16-30' | '31-60' | '60+';

export interface TrustScoreResult {
  score: number;
  label: TrustLabel;
  overdueDays: number;
  ageingBucket: AgeingBucket;
  suggestedLimitPaise: number;
}

export function computeTrustScore(
  party: Party,
  transactions: Transaction[],
  balance: PartyBalanceSummary,
  asOfDate: string = todayIST()
): TrustScoreResult {
  let score = 60; // Base score for new customers (PRD Section 16)

  const partyTxs = transactions.filter((t) => t.partyId === party.id && !t.isVoid);
  const payments = partyTxs.filter((t) => t.direction === 'got');
  const credits = partyTxs.filter((t) => t.direction === 'gave');

  // Positive signals: regular payments & settled balance
  score += Math.min(20, payments.length * 5);
  if (balance.totalDuePaise === 0 && credits.length > 0) {
    score += 15;
  }

  // Overdue days calculation
  const overdueDays =
    balance.nextDueDate && balance.totalDuePaise > 0
      ? Math.max(0, diffDays(balance.nextDueDate, asOfDate))
      : 0;

  if (overdueDays > 0) {
    score -= Math.min(40, Math.floor(overdueDays / 3) * 2 + 5);
  }
  if (balance.interestPaise > 0) {
    score -= 10;
  }
  if (balance.isOverLimit) {
    score -= 15;
  }

  score = Math.max(0, Math.min(100, score));

  const label: TrustLabel =
    score >= 80 ? 'Trusted' : score >= 50 ? 'Average' : 'Risky';

  let ageingBucket: AgeingBucket = 'current';
  if (overdueDays >= 60) ageingBucket = '60+';
  else if (overdueDays >= 31) ageingBucket = '31-60';
  else if (overdueDays >= 16) ageingBucket = '16-30';
  else if (overdueDays >= 1) ageingBucket = '1-15';

  // Suggested credit limit guidance
  const suggestedLimitPaise =
    label === 'Trusted' ? 25_000_00 : label === 'Average' ? 10_000_00 : 3_000_00;

  return {
    score,
    label,
    overdueDays,
    ageingBucket,
    suggestedLimitPaise,
  };
}
