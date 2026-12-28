export type RatePeriod = 'monthly' | 'yearly';
export type InterestType = 'simple' | 'compound';
export type GraceFrom = 'entry_date' | 'due_date';
export type CapType = 'none' | 'percent_of_principal' | 'fixed_amount';
export type AllocationRule = 'interest_first' | 'principal_first';

export interface InterestPolicySnapshot {
  interestEnabled: boolean;
  graceValue: number; // e.g., 30 or 2
  graceUnit: 'days' | 'months';
  graceFrom: GraceFrom;
  ratePercent: number; // e.g., 5 for 5%
  ratePeriod: RatePeriod;
  interestType: InterestType;
  capType: CapType;
  capValue: number; // percent (e.g., 20) or paise (for fixed_amount)
  minInterestPaise: number; // optional minimum interest in paise
  allocationRule: AllocationRule;
  _isImported?: boolean;
  _paymentMode?: 'cash' | 'upi' | 'bank';
}

export interface CreditEntry {
  id: string;
  principalPaise: number;
  entryDate: string; // YYYY-MM-DD (IST)
  dueDate: string; // YYYY-MM-DD (IST)
  interestFreeTill: string; // YYYY-MM-DD (IST)
  policy: InterestPolicySnapshot;
}

export interface PaymentEvent {
  id: string;
  date: string; // YYYY-MM-DD (IST)
  amountPaise: number;
  targetEntryId?: string;
}

export interface WaiverEvent {
  id: string;
  date: string; // YYYY-MM-DD (IST)
  entryId: string;
  amountPaise: number;
  type: 'waiver' | 'settlement_discount';
  reason: string;
}

export interface EntryInterestState {
  entryId: string;
  originalPrincipalPaise: number;
  outstandingPrincipalPaise: number;
  accruedInterestPaise: number;
  waivedInterestPaise: number;
  settlementDiscountPaise: number;
  netInterestPaise: number;
  totalDuePaise: number;
  interestStartDate: string; // YYYY-MM-DD
  daysAfterInterestStart: number;
}
