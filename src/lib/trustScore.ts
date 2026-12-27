import { diffDays } from './interest/engine';
import { Party, PartyBalanceSummary, Transaction } from '@/store/useUdhaarStore';
import { todayIST } from './format';

export type TrustLabel = 'Trusted' | 'Average' | 'Risky';
export type TrustSignalColor = 'green' | 'yellow' | 'red';
export type AgeingBucket = 'current' | '1-15' | '16-30' | '31-60' | '60+';

export interface TrustScoreResult {
  score: number;
  label: TrustLabel;
  signalColor: TrustSignalColor;
  signalTitle: string;
  signalSubtitle: string;
  overdueDays: number;
  pendingDays: number;
  daysSinceLastPayment: number | null;
  ageingBucket: AgeingBucket;
  suggestedLimitPaise: number;
}

export function computeTrustScore(
  party: Party,
  transactions: Transaction[],
  balance: PartyBalanceSummary,
  asOfDate: string = todayIST()
): TrustScoreResult {
  let score = 60; // Base score for new customers

  const partyTxs = transactions.filter(
    (t) => t.partyId === party.id && !t.isVoid && !t.archivedFromUi
  );
  const creditDir = party.type === 'supplier' ? 'got' : 'gave';
  const paymentDir = party.type === 'supplier' ? 'gave' : 'got';

  const payments = partyTxs.filter((t) => t.direction === paymentDir);
  const credits = partyTxs.filter((t) => t.direction === creditDir);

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

  // Oldest credit entry date when balance is pending
  const oldestCreditDate = credits.reduce(
    (min, t) => (!min || t.entryDate < min ? t.entryDate : min),
    ''
  );
  const pendingDays =
    balance.totalDuePaise > 0 && oldestCreditDate
      ? Math.max(0, diffDays(oldestCreditDate, asOfDate))
      : 0;

  // Days since last payment received
  const latestPaymentDate = payments.reduce(
    (max, t) => (t.entryDate > max ? t.entryDate : max),
    ''
  );
  const daysSinceLastPayment = latestPaymentDate
    ? Math.max(0, diffDays(latestPaymentDate, asOfDate))
    : oldestCreditDate
    ? Math.max(0, diffDays(oldestCreditDate, asOfDate))
    : null;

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

  // Green / Yellow / Red decision signal ("Udhaar doon ya nahi")
  let signalColor: TrustSignalColor = 'yellow';
  let signalTitle = 'PEELA — Dhyan se dein';
  let signalSubtitle = 'Limit aur pending din dekh kar naya udhaar dein.';

  if (label === 'Risky' || balance.isOverLimit || overdueDays > 15) {
    signalColor = 'red';
    signalTitle = 'LAAL — Pehle purana clear karwao!';
    signalSubtitle = balance.isOverLimit
      ? 'Credit limit paar ho chuki hai.'
      : overdueDays > 0
      ? `${overdueDays} din se overdue hai.`
      : 'Payment history risky hai.';
  } else if (label === 'Trusted' && overdueDays === 0) {
    signalColor = 'green';
    signalTitle = 'HARA — Sahi Aadmi hai';
    signalSubtitle = 'Time par payment aata hai, naya udhaar de sakte ho.';
  }

  let ageingBucket: AgeingBucket = 'current';
  if (overdueDays >= 60) ageingBucket = '60+';
  else if (overdueDays >= 31) ageingBucket = '31-60';
  else if (overdueDays >= 16) ageingBucket = '16-30';
  else if (overdueDays >= 1) ageingBucket = '1-15';

  const suggestedLimitPaise =
    party.creditLimitPaise !== undefined && party.creditLimitPaise > 0
      ? party.creditLimitPaise
      : label === 'Trusted'
      ? 25_000_00
      : label === 'Average'
      ? 10_000_00
      : 3_000_00;

  return {
    score,
    label,
    signalColor,
    signalTitle,
    signalSubtitle,
    overdueDays,
    pendingDays,
    daysSinceLastPayment,
    ageingBucket,
    suggestedLimitPaise,
  };
}
