import { describe, expect, it } from 'vitest';
import {
  buildEntryMessage,
  buildReminderMessage,
  buildWhatsAppReceiptText,
  formatTimeIN,
  isValidPromiseDate,
} from './format';

describe('Message payment footer & promise date validation', () => {
  const requiredLines = [
    'Payment karein:',
    'UPI ID: 7006506721@jkb',
    'GPay / PhonePe / Paytm: 7006506721',
    'Order ke liye: https://premiumstorekathua.shop - Kathua Fresh',
  ];

  it('includes full payment details in entry and payment received messages across all languages', () => {
    for (const language of ['hinglish', 'hindi', 'english'] as const) {
      for (const direction of ['gave', 'got'] as const) {
        const msg = buildEntryMessage({
          language,
          partyName: 'Ramesh',
          direction,
          amountPaise: 10000,
          balancePaise: 50000,
        });
        for (const line of requiredLines) {
          expect(msg).toContain(line);
        }
        expect(msg).toContain('Kathua Fresh');
        expect(msg).not.toContain('Premium General Store');
      }
    }
  });

  it('includes full payment details in reminder and receipt messages across all languages', () => {
    for (const language of ['hinglish', 'hindi', 'english'] as const) {
      const msg = buildReminderMessage({
        language,
        partyName: 'Ramesh',
        balancePaise: 50000,
      });
      for (const line of requiredLines) {
        expect(msg).toContain(line);
      }
      expect(msg).toContain('Kathua Fresh');
      expect(msg).not.toContain('Premium General Store');
    }
    const receipt = buildWhatsAppReceiptText({
      customerName: 'Ramesh',
      amountPaise: 10000,
      entryDate: '2026-12-28',
      interestFreeTill: '2027-01-27',
      policy: {
        interestEnabled: true,
        graceValue: 30,
        graceUnit: 'days',
        graceFrom: 'entry_date',
        ratePercent: 3,
        ratePeriod: 'monthly',
        interestType: 'simple',
        capType: 'none',
        capValue: 0,
        minInterestPaise: 0,
        allocationRule: 'interest_first',
      },
    });
    for (const line of requiredLines) {
      expect(receipt).toContain(line);
    }
  });

  it('rejects partial/corrupt promise dates like 0202 or 1920 and accepts valid 2027 dates', () => {
    expect(isValidPromiseDate('2027-01-15')).toBe(true);
    expect(isValidPromiseDate('2026-12-28')).toBe(true);
    expect(isValidPromiseDate('0202-12-28')).toBe(false);
    expect(isValidPromiseDate('1920-01-15')).toBe(false);
    expect(isValidPromiseDate('2027-02-30')).toBe(false);
    expect(isValidPromiseDate('')).toBe(false);
  });

  it('formats IST entry timestamps cleanly and returns empty string for invalid input', () => {
    expect(formatTimeIN('2026-12-28T10:21:00.000Z')).toBe('03:51 PM');
    expect(formatTimeIN('')).toBe('');
    expect(formatTimeIN(undefined)).toBe('');
  });
});
