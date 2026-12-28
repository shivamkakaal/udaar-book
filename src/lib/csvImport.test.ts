import { describe, expect, it } from 'vitest';
import {
  normalizeImportDate,
  parseAmountToPaise,
  parseOldEntriesCsv,
  planOldEntriesImport,
} from './csvImport';

describe('Old Entries CSV Import parser & planner', () => {
  it('normalizes YYYY-MM-DD, DD/MM/YYYY, DD-MM-YY and DD MMM YYYY dates accurately', () => {
    expect(normalizeImportDate('2026-10-05')).toBe('2026-10-05');
    expect(normalizeImportDate('05/10/2026')).toBe('2026-10-05');
    expect(normalizeImportDate('5-2-26')).toBe('2026-02-05');
    expect(normalizeImportDate('15 Oct 2026')).toBe('2026-10-15');
    expect(normalizeImportDate('31/02/2026')).toBeNull();
    expect(normalizeImportDate('bad-date')).toBeNull();
  });

  it('parses currency symbols and comma-separated rupee amounts', () => {
    expect(parseAmountToPaise('₹1,250.50')).toBe(125050);
    expect(parseAmountToPaise('Rs. 500')).toBe(50000);
    expect(parseAmountToPaise('')).toBe(0);
    expect(parseAmountToPaise('-')).toBe(0);
    expect(parseAmountToPaise('invalid')).toBeNull();
  });

  it('parses quoted notes/names, matches parties case-insensitively, removes old Opening Balance, and blocks duplicate re-imports', () => {
    const csv = [
      'Date,CustomerName,Note,YouGave,YouGot',
      '12/10/2026,"ramesh kumar","2kg Sugar, 1L Oil",1500,0',
      '15/10/2026,"Ramesh   Kumar","Cash jama",0,500',
      '2026-11-01,"Sita General","Naya udhaar",2200,0',
    ].join('\n');

    const parsed = parseOldEntriesCsv(csv);
    expect(parsed.error).toBeUndefined();
    expect(parsed.entries).toHaveLength(3);
    expect(parsed.entries[0].note).toBe('2kg Sugar, 1L Oil');
    expect(parsed.entries[0].date).toBe('2026-10-12');

    const existingParties = [
      { id: 'p-ramesh', bookId: 'b1', name: 'Ramesh Kumar' },
      { id: 'p-other', bookId: 'b1', name: 'Other Party' },
    ];
    const existingTransactions = [
      {
        id: 'tx-open-ramesh',
        bookId: 'b1',
        partyId: 'p-ramesh',
        direction: 'gave' as const,
        amountPaise: 1000_00,
        entryDate: '2026-12-20',
        note: 'Opening Balance',
        isOpeningBalance: true,
      },
      {
        id: 'tx-open-other',
        bookId: 'b1',
        partyId: 'p-other',
        direction: 'gave' as const,
        amountPaise: 800_00,
        entryDate: '2026-12-20',
        note: 'Opening Balance',
        isOpeningBalance: true,
      },
    ];

    const plan1 = planOldEntriesImport({
      parseResult: parsed,
      bookId: 'b1',
      existingParties,
      existingTransactions,
      importedCsvHashes: [],
    });

    expect(plan1.isDuplicateFile).toBe(false);
    expect(plan1.matchedPartiesCount).toBe(1);
    expect(plan1.matchedPartyNames).toEqual(['Ramesh Kumar']);
    expect(plan1.newPartyNames).toEqual(['Sita General']);
    expect(plan1.entriesToImport).toHaveLength(3);
    // Removes ONLY Ramesh Kumar's old Opening Balance, NOT Other Party's Opening Balance
    expect(plan1.openingBalancesToRemove.map((o) => o.id)).toEqual(['tx-open-ramesh']);

    // Re-importing same file hash is blocked
    const planDupHash = planOldEntriesImport({
      parseResult: parsed,
      bookId: 'b1',
      existingParties,
      existingTransactions,
      importedCsvHashes: [plan1.csvHash],
    });
    expect(planDupHash.isDuplicateFile).toBe(true);
    expect(planDupHash.duplicateReason).toBe('file_hash');
    expect(planDupHash.entriesToImport).toHaveLength(0);
    expect(planDupHash.openingBalancesToRemove).toHaveLength(0);

    // Re-importing same rows from another device (empty hashes, existing txs) is also blocked
    const planDupRows = planOldEntriesImport({
      parseResult: parsed,
      bookId: 'b1',
      existingParties: [
        ...existingParties,
        { id: 'p-sita', bookId: 'b1', name: 'Sita General' },
      ],
      existingTransactions: [
        {
          id: 'tx-1',
          bookId: 'b1',
          partyId: 'p-ramesh',
          direction: 'gave',
          amountPaise: 1500_00,
          entryDate: '2026-10-12',
          note: '2kg Sugar, 1L Oil',
        },
        {
          id: 'tx-2',
          bookId: 'b1',
          partyId: 'p-ramesh',
          direction: 'got',
          amountPaise: 500_00,
          entryDate: '2026-10-15',
          note: 'Cash jama',
        },
        {
          id: 'tx-3',
          bookId: 'b1',
          partyId: 'p-sita',
          direction: 'gave',
          amountPaise: 2200_00,
          entryDate: '2026-11-01',
          note: 'Naya udhaar',
        },
      ],
      importedCsvHashes: [],
    });
    expect(planDupRows.isDuplicateFile).toBe(true);
    expect(planDupRows.duplicateReason).toBe('all_rows_exist');
    expect(planDupRows.entriesToImport).toHaveLength(0);
  });

  it('preserves intentional duplicate rows within the first CSV import while catching exact re-import', () => {
    const csv = [
      'Date,CustomerName,Note,YouGave,YouGot',
      '2026-10-15,Ramesh,Chini,500,0',
      '2026-10-15,Ramesh,Chini,500,0',
    ].join('\n');

    const parsed = parseOldEntriesCsv(csv);
    const plan = planOldEntriesImport({
      parseResult: parsed,
      bookId: 'b1',
      existingParties: [{ id: 'p1', bookId: 'b1', name: 'Ramesh' }],
      existingTransactions: [],
      importedCsvHashes: [],
    });
    expect(plan.isDuplicateFile).toBe(false);
    expect(plan.entriesToImport).toHaveLength(2);
  });
});
