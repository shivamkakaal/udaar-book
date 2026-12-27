import {
  CreditEntry,
  EntryInterestState,
  InterestPolicySnapshot,
  PaymentEvent,
  WaiverEvent,
} from './types';

/**
 * Parse a YYYY-MM-DD string into a UTC midnight Date object to avoid local timezone drift.
 */
export function parseISODate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function formatISODate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(dateStr: string, days: number): string {
  const d = parseISODate(dateStr);
  d.setUTCDate(d.getUTCDate() + days);
  return formatISODate(d);
}

export function addMonths(dateStr: string, months: number): string {
  const d = parseISODate(dateStr);
  const targetMonth = d.getUTCMonth() + months;
  d.setUTCMonth(targetMonth);
  return formatISODate(d);
}

/**
 * Calendar days between two YYYY-MM-DD dates (end - start).
 */
export function diffDays(startStr: string, endStr: string): number {
  const start = parseISODate(startStr).getTime();
  const end = parseISODate(endStr).getTime();
  return Math.floor((end - start) / (1000 * 60 * 60 * 24));
}

/**
 * Compute interest-free-till date from entryDate/dueDate and policy.
 */
export function computeInterestFreeTill(
  entryDate: string,
  dueDate: string,
  policy: Pick<InterestPolicySnapshot, 'graceValue' | 'graceUnit' | 'graceFrom'>
): string {
  const baseDate = policy.graceFrom === 'due_date' ? dueDate : entryDate;
  if (policy.graceUnit === 'months') {
    return addMonths(baseDate, policy.graceValue);
  }
  return addDays(baseDate, policy.graceValue);
}

/**
 * Round half up to whole paise.
 */
export function roundHalfUp(value: number): number {
  return Math.floor(value + 0.5);
}

/**
 * Calculate accrued interest for a single principal amount over `days` after interestFreeTill.
 * Note: Interest starts the day after `interestFreeTill` (so `days` = diffDays(interestFreeTill, asOfDate)).
 * If `days <= 0`, interest is 0.
 */
export function calculateAccruedInterestPaise(
  principalPaise: number,
  daysAfterInterestFreeTill: number,
  policy: InterestPolicySnapshot
): number {
  if (
    !policy.interestEnabled ||
    principalPaise <= 0 ||
    daysAfterInterestFreeTill <= 0 ||
    !(policy.ratePercent > 0)
  ) {
    return 0;
  }

  const rDecimal = policy.ratePercent / 100;
  let rawInterest = 0;

  if (policy.interestType === 'simple') {
    if (policy.ratePeriod === 'monthly') {
      rawInterest = principalPaise * rDecimal * (daysAfterInterestFreeTill / 30);
    } else {
      rawInterest = principalPaise * rDecimal * (daysAfterInterestFreeTill / 365);
    }
  } else {
    // Compound monthly: m full 30-day months + extra days e
    // If ratePeriod is yearly, convert to monthly equivalent r/12
    const monthlyRate = policy.ratePeriod === 'monthly' ? rDecimal : rDecimal / 12;
    const m = Math.floor(daysAfterInterestFreeTill / 30);
    const e = daysAfterInterestFreeTill % 30;
    const factor = Math.pow(1 + monthlyRate, m) * (1 + monthlyRate * (e / 30));
    rawInterest = principalPaise * factor - principalPaise;
  }

  let interestPaise = roundHalfUp(rawInterest);

  // Apply cap if configured
  if (policy.capType === 'percent_of_principal' && policy.capValue > 0) {
    const maxCap = roundHalfUp(principalPaise * (policy.capValue / 100));
    interestPaise = Math.min(interestPaise, maxCap);
  } else if (policy.capType === 'fixed_amount' && policy.capValue > 0) {
    interestPaise = Math.min(interestPaise, policy.capValue);
  }

  // Apply minimum interest if configured and interest > 0
  if (interestPaise > 0 && policy.minInterestPaise > 0 && interestPaise < policy.minInterestPaise) {
    interestPaise = policy.minInterestPaise;
  }

  return Math.max(0, interestPaise);
}

/**
 * Compute full ledger interest state for a list of credit entries, payments, and waivers as of `asOfDate`.
 * Processes events chronologically so partial payments reduce principal from the payment date onwards.
 */
export function computeLedgerInterest(
  entries: CreditEntry[],
  payments: PaymentEvent[],
  waivers: WaiverEvent[],
  asOfDate: string
): EntryInterestState[] {
  // Sort entries oldest first
  const sortedEntries = [...entries].sort((a, b) => a.entryDate.localeCompare(b.entryDate));
  const sortedPayments = [...payments].sort((a, b) => a.date.localeCompare(b.date));
  const sortedWaivers = [...waivers].sort((a, b) => a.date.localeCompare(b.date));

  // Track mutable state per entry
  const stateMap = new Map<
    string,
    {
      entry: CreditEntry;
      outstandingPrincipalPaise: number;
      accruedInterestPaise: number;
      waivedInterestPaise: number;
      settlementDiscountPaise: number;
      lastAccrualDate: string; // Either interestFreeTill or last payment date
    }
  >();

  for (const entry of sortedEntries) {
    stateMap.set(entry.id, {
      entry,
      outstandingPrincipalPaise: entry.principalPaise,
      accruedInterestPaise: 0,
      waivedInterestPaise: 0,
      settlementDiscountPaise: 0,
      lastAccrualDate: entry.interestFreeTill,
    });
  }

  const accrueUpTo = (st: NonNullable<ReturnType<typeof stateMap.get>>, targetDate: string) => {
    if (targetDate <= st.lastAccrualDate) return;
    if (st.outstandingPrincipalPaise <= 0 || !st.entry.policy.interestEnabled) {
      st.lastAccrualDate = targetDate;
      return;
    }
    const days = diffDays(st.lastAccrualDate, targetDate);
    if (days > 0) {
      const added = calculateAccruedInterestPaise(
        st.outstandingPrincipalPaise,
        days,
        st.entry.policy
      );
      st.accruedInterestPaise += added;
      // Re-enforce cap on total accrued interest
      const { capType, capValue } = st.entry.policy;
      if (capType === 'percent_of_principal' && capValue > 0) {
        const maxCap = roundHalfUp(st.entry.principalPaise * (capValue / 100));
        st.accruedInterestPaise = Math.min(st.accruedInterestPaise, maxCap);
      } else if (capType === 'fixed_amount' && capValue > 0) {
        st.accruedInterestPaise = Math.min(st.accruedInterestPaise, capValue);
      }
      st.lastAccrualDate = targetDate;
    }
  };

  // Merge payments and waivers chronologically
  type TimelineEvent =
    | { kind: 'payment'; date: string; data: PaymentEvent }
    | { kind: 'waiver'; date: string; data: WaiverEvent };

  const timeline: TimelineEvent[] = [
    ...sortedPayments.map((p) => ({ kind: 'payment' as const, date: p.date, data: p })),
    ...sortedWaivers.map((w) => ({ kind: 'waiver' as const, date: w.date, data: w })),
  ].sort((a, b) => {
    const dateCmp = a.date.localeCompare(b.date);
    if (dateCmp !== 0) return dateCmp;
    // Process waivers/settlement discounts before payments on the same day
    if (a.kind === b.kind) return 0;
    return a.kind === 'waiver' ? -1 : 1;
  });

  for (const ev of timeline) {
    if (ev.date > asOfDate) break;

    if (ev.kind === 'waiver') {
      const st = stateMap.get(ev.data.entryId);
      if (!st) continue;
      accrueUpTo(st, ev.date);
      if (ev.data.type === 'waiver') {
        st.waivedInterestPaise += ev.data.amountPaise;
      } else {
        st.settlementDiscountPaise += ev.data.amountPaise;
      }
    } else {
      let remainingPayment = ev.data.amountPaise;
      const targetEntries = ev.data.targetEntryId
        ? [stateMap.get(ev.data.targetEntryId)].filter(Boolean)
        : sortedEntries.map((e) => stateMap.get(e.id)).filter(Boolean);

      for (const st of targetEntries) {
        if (!st || remainingPayment <= 0) break;
        if (st.entry.entryDate > ev.date) continue;

        accrueUpTo(st, ev.date);

        const netInterest = Math.max(
          0,
          st.accruedInterestPaise - st.waivedInterestPaise - st.settlementDiscountPaise
        );

        if (st.entry.policy.allocationRule === 'interest_first') {
          const interestPaid = Math.min(remainingPayment, netInterest);
          st.accruedInterestPaise = Math.max(0, st.accruedInterestPaise - interestPaid);
          remainingPayment -= interestPaid;

          const principalPaid = Math.min(remainingPayment, st.outstandingPrincipalPaise);
          st.outstandingPrincipalPaise = Math.max(0, st.outstandingPrincipalPaise - principalPaid);
          remainingPayment -= principalPaid;
        } else {
          const principalPaid = Math.min(remainingPayment, st.outstandingPrincipalPaise);
          st.outstandingPrincipalPaise = Math.max(0, st.outstandingPrincipalPaise - principalPaid);
          remainingPayment -= principalPaid;

          const interestPaid = Math.min(remainingPayment, netInterest);
          st.accruedInterestPaise = Math.max(0, st.accruedInterestPaise - interestPaid);
          remainingPayment -= interestPaid;
        }
      }
    }
  }

  // Final accrual up to asOfDate
  const results: EntryInterestState[] = [];
  for (const entry of sortedEntries) {
    const st = stateMap.get(entry.id)!;
    accrueUpTo(st, asOfDate);

    const netInterestPaise = Math.max(
      0,
      st.accruedInterestPaise - st.waivedInterestPaise - st.settlementDiscountPaise
    );
    const totalDuePaise = st.outstandingPrincipalPaise + netInterestPaise;
    const daysAfterInterestStart = Math.max(0, diffDays(entry.interestFreeTill, asOfDate));

    results.push({
      entryId: entry.id,
      originalPrincipalPaise: entry.principalPaise,
      outstandingPrincipalPaise: st.outstandingPrincipalPaise,
      accruedInterestPaise: st.accruedInterestPaise,
      waivedInterestPaise: st.waivedInterestPaise,
      settlementDiscountPaise: st.settlementDiscountPaise,
      netInterestPaise,
      totalDuePaise,
      interestStartDate: addDays(entry.interestFreeTill, 1),
      daysAfterInterestStart,
    });
  }

  return results;
}
