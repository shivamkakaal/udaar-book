import { describe, it, expect } from 'vitest';
import {
  calculateAccruedInterestPaise,
  computeLedgerInterest,
  computeInterestFreeTill,
} from './engine';
import { CreditEntry, InterestPolicySnapshot } from './types';

const basePolicy: InterestPolicySnapshot = {
  interestEnabled: true,
  graceValue: 2,
  graceUnit: 'months',
  graceFrom: 'entry_date',
  ratePercent: 5,
  ratePeriod: 'monthly',
  interestType: 'simple',
  capType: 'none',
  capValue: 0,
  minInterestPaise: 0,
  allocationRule: 'interest_first',
};

describe('Udhaar Book Interest Engine - 8 Worked Examples (PRD 6.4)', () => {
  it('Example 1: Simple interest, paid late (3 months = 90 days @ 5%/mo on Rs 10,000)', () => {
    const interest = calculateAccruedInterestPaise(10_000_00, 90, basePolicy);
    expect(interest).toBe(1_500_00);
  });

  it('Example 2: Paid inside grace (Rs 10,000 on 20 Feb, grace till 1 Mar)', () => {
    const entry: CreditEntry = {
      id: 'e2',
      principalPaise: 10_000_00,
      entryDate: '2026-01-01',
      dueDate: '2026-03-01',
      interestFreeTill: '2026-03-01',
      policy: basePolicy,
    };
    const [res] = computeLedgerInterest(
      [entry],
      [{ id: 'p2', date: '2026-02-20', amountPaise: 10_000_00 }],
      [],
      '2026-06-01'
    );
    expect(res.accruedInterestPaise).toBe(0);
    expect(res.outstandingPrincipalPaise).toBe(0);
    expect(res.totalDuePaise).toBe(0);
  });

  it('Example 3: Compound monthly (3 months = 90 days @ 5%/mo on Rs 10,000)', () => {
    const compoundPolicy: InterestPolicySnapshot = {
      ...basePolicy,
      interestType: 'compound',
    };
    const interest = calculateAccruedInterestPaise(10_000_00, 90, compoundPolicy);
    // 10,000 * 1.05^3 - 10,000 = 1,576.25 -> 157625 paise
    expect(interest).toBe(1_576_25);
  });

  it('Example 4: Partial payment (interest first, then principal)', () => {
    // Policy: 2 months grace from 1 Jan -> 1 Mar.
    // On 1 May (60 days after 1 Mar = 2 months): interest = 10,000 * 5% * 2 = 1,000.
    // Customer pays 4,000 -> 1,000 to interest, 3,000 to principal -> 7,000 left.
    // From 1 May to 31 May (30 days = 1 month): interest = 7,000 * 5% * 1 = 350.
    // Total due = 7,350.
    const entry: CreditEntry = {
      id: 'e4',
      principalPaise: 10_000_00,
      entryDate: '2026-01-01',
      dueDate: '2026-03-01',
      interestFreeTill: '2026-03-01',
      policy: basePolicy,
    };
    const [res] = computeLedgerInterest(
      [entry],
      [{ id: 'p4', date: '2026-04-30', amountPaise: 4_000_00 }], // 60 days after 2026-03-01
      [],
      '2026-05-30' // 30 days after 2026-04-30
    );
    expect(res.outstandingPrincipalPaise).toBe(7_000_00);
    expect(res.netInterestPaise).toBe(350_00);
    expect(res.totalDuePaise).toBe(7_350_00);
  });

  it('Example 5: Cap (20% of principal = Rs 2,000, uncapped 6 months = Rs 3,000)', () => {
    const cappedPolicy: InterestPolicySnapshot = {
      ...basePolicy,
      capType: 'percent_of_principal',
      capValue: 20,
    };
    const interest = calculateAccruedInterestPaise(10_000_00, 180, cappedPolicy);
    expect(interest).toBe(2_000_00);
  });

  it('Example 6: Yearly rate (24% per year simple, 45 days on Rs 10,000 = Rs 295.89)', () => {
    const yearlyPolicy: InterestPolicySnapshot = {
      ...basePolicy,
      ratePercent: 24,
      ratePeriod: 'yearly',
    };
    const interest = calculateAccruedInterestPaise(10_000_00, 45, yearlyPolicy);
    expect(interest).toBe(295_89);
  });

  it('Example 7: Waiver (Accrued Rs 1,500, Owner waives Rs 500 -> Net Rs 1,000)', () => {
    const entry: CreditEntry = {
      id: 'e7',
      principalPaise: 10_000_00,
      entryDate: '2026-01-01',
      dueDate: '2026-03-01',
      interestFreeTill: '2026-03-01',
      policy: basePolicy,
    };
    const [res] = computeLedgerInterest(
      [entry],
      [],
      [
        {
          id: 'w7',
          date: '2026-05-30',
          entryId: 'e7',
          amountPaise: 500_00,
          type: 'waiver',
          reason: 'Regular customer, paid fully',
        },
      ],
      '2026-05-30' // 90 days after 2026-03-01
    );
    expect(res.accruedInterestPaise).toBe(1_500_00);
    expect(res.waivedInterestPaise).toBe(500_00);
    expect(res.netInterestPaise).toBe(1_000_00);
    expect(res.totalDuePaise).toBe(11_000_00);
  });

  it('Example 8: Settlement discount (Principal Rs 7,000 + interest Rs 350, pays 7,000 + 350 discount = 0)', () => {
    const entry: CreditEntry = {
      id: 'e8',
      principalPaise: 7_000_00,
      entryDate: '2026-03-01',
      dueDate: '2026-05-01',
      interestFreeTill: '2026-05-01',
      policy: basePolicy,
    };
    const [res] = computeLedgerInterest(
      [entry],
      [{ id: 'p8', date: '2026-05-31', amountPaise: 7_000_00 }],
      [
        {
          id: 'w8',
          date: '2026-05-31',
          entryId: 'e8',
          amountPaise: 350_00,
          type: 'settlement_discount',
          reason: 'Full settlement today',
        },
      ],
      '2026-05-31' // 30 days after 2026-05-01
    );
    expect(res.outstandingPrincipalPaise).toBe(0);
    expect(res.netInterestPaise).toBe(0);
    expect(res.totalDuePaise).toBe(0);
  });

  it('computes interest-free-till date correctly for days and months', () => {
    expect(
      computeInterestFreeTill('2026-01-01', '2026-01-15', {
        graceValue: 2,
        graceUnit: 'months',
        graceFrom: 'entry_date',
      })
    ).toBe('2026-03-01');
    expect(
      computeInterestFreeTill('2026-12-12', '2026-12-12', {
        graceValue: 60,
        graceUnit: 'days',
        graceFrom: 'entry_date',
      })
    ).toBe('2027-02-10');
  });
});
