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
  ageingByEntry: { '0-15': number; '16-30': number; '31-60': number; '60+': number };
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

  // FIFO unpaid credit allocation to find accurate pending age and per-bucket breakdown
  const sortedCredits = [...credits].sort((a, b) => a.entryDate.localeCompare(b.entryDate));
  let paidPool = payments.reduce((sum, p) => sum + p.amountPaise, 0);
  const unpaidEntries: Array<{ entryDate: string; unpaidPaise: number; daysOld: number }> = [];
  for (const c of sortedCredits) {
    const covered = Math.min(c.amountPaise, paidPool);
    paidPool -= covered;
    const unpaid = Math.max(0, c.amountPaise - covered);
    if (unpaid > 0) {
      unpaidEntries.push({
        entryDate: c.entryDate,
        unpaidPaise: unpaid,
        daysOld: Math.max(0, diffDays(c.entryDate, asOfDate)),
      });
    }
  }

  const oldestCreditDate =
    unpaidEntries[0]?.entryDate ??
    credits.reduce((min, t) => (!min || t.entryDate < min ? t.entryDate : min), '');
  const pendingDays =
    balance.totalDuePaise > 0 && oldestCreditDate
      ? Math.max(0, diffDays(oldestCreditDate, asOfDate))
      : 0;

  const ageingByEntry = { '0-15': 0, '16-30': 0, '31-60': 0, '60+': 0 };
  if (balance.totalDuePaise > 0) {
    if (unpaidEntries.length > 0) {
      let assignedPrincipal = 0;
      for (const u of unpaidEntries) {
        assignedPrincipal += u.unpaidPaise;
        if (u.daysOld >= 60) ageingByEntry['60+'] += u.unpaidPaise;
        else if (u.daysOld >= 31) ageingByEntry['31-60'] += u.unpaidPaise;
        else if (u.daysOld >= 16) ageingByEntry['16-30'] += u.unpaidPaise;
        else ageingByEntry['0-15'] += u.unpaidPaise;
      }
      // Put any extra balance (e.g. accrued interest) into oldest unpaid bucket
      const diffExtra = balance.totalDuePaise - assignedPrincipal;
      if (diffExtra > 0) {
        const d0 = unpaidEntries[0].daysOld;
        if (d0 >= 60) ageingByEntry['60+'] += diffExtra;
        else if (d0 >= 31) ageingByEntry['31-60'] += diffExtra;
        else if (d0 >= 16) ageingByEntry['16-30'] += diffExtra;
        else ageingByEntry['0-15'] += diffExtra;
      }
    } else {
      if (pendingDays >= 60) ageingByEntry['60+'] += balance.totalDuePaise;
      else if (pendingDays >= 31) ageingByEntry['31-60'] += balance.totalDuePaise;
      else if (pendingDays >= 16) ageingByEntry['16-30'] += balance.totalDuePaise;
      else ageingByEntry['0-15'] += balance.totalDuePaise;
    }
  }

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
  if (balance.totalDuePaise > 0) {
    if (pendingDays >= 60) ageingBucket = '60+';
    else if (pendingDays >= 31) ageingBucket = '31-60';
    else if (pendingDays >= 16) ageingBucket = '16-30';
    else ageingBucket = '1-15';
  }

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
    ageingByEntry,
    suggestedLimitPaise,
  };
}
