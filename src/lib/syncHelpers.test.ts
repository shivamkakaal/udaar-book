import { describe, expect, it } from 'vitest';
import {
  coalesceSyncQueue,
  countSyncOperations,
  detectImportedTxIds,
  getRetryDelayMs,
  QueuedSyncItem,
} from './syncHelpers';

describe('Sync queue coalescing, batching, backoff & imported entry detection', () => {
  it('coalesces 734 individual ADD_TRANSACTION queue items into 3 BATCH_SYNC chunks while preserving total pending count', () => {
    const queue: QueuedSyncItem[] = Array.from({ length: 734 }, (_, i) => ({
      type: 'ADD_TRANSACTION',
      payload: {
        id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
        bookId: 'book-1',
        partyId: 'party-1',
        direction: 'gave',
        amountPaise: 10000,
        entryDate: '2026-10-01',
      },
    }));

    const coalesced = coalesceSyncQueue(queue, 200, 250);
    expect(coalesced).toHaveLength(3); // 250 + 250 + 234
    expect(coalesced.every((c) => c.type === 'BATCH_SYNC')).toBe(true);
    expect(countSyncOperations(coalesced)).toBe(734);
    expect(countSyncOperations(coalesced.slice(1))).toBe(484);
  });

  it('orders coalesced ADD_PARTY batches before ADD_TRANSACTION batches and drops pre-restore mutations', () => {
    const queue: QueuedSyncItem[] = [
      { type: 'ADD_TRANSACTION', payload: { id: 'tx-old', bookId: 'b1' } },
      { type: 'RESTORE_BACKUP', payload: { bookId: 'b1', parties: [], transactions: [] } },
      { type: 'ADD_PARTY', payload: { id: 'p-1', bookId: 'b1', name: 'Ramesh' } },
      { type: 'ADD_TRANSACTION', payload: { id: 'tx-1', bookId: 'b1', partyId: 'p-1' } },
    ];
    const coalesced = coalesceSyncQueue(queue);
    expect(coalesced).toHaveLength(3);
    expect(coalesced[0].type).toBe('RESTORE_BACKUP');
    expect(coalesced[1].type).toBe('BATCH_SYNC');
    expect((coalesced[1].payload as { parties: unknown[] }).parties).toHaveLength(1);
    expect(coalesced[2].type).toBe('BATCH_SYNC');
    expect((coalesced[2].payload as { transactions: unknown[] }).transactions).toHaveLength(1);
  });

  it('detects both newly marked and legacy burst-imported old entries while ignoring manual entries', () => {
    const txs = [
      // Legacy 6-entry burst within 100ms, backdated entryDate
      ...Array.from({ length: 6 }, (_, i) => ({
        id: `imp-${i}`,
        entryDate: '2026-10-01',
        createdAt: `2026-12-28T11:21:00.00${i}Z`,
      })),
      // Single manual entry added hours later
      {
        id: 'manual-1',
        entryDate: '2026-12-28',
        createdAt: '2026-12-28T15:00:00.000Z',
      },
      // Manual opening balance must never be marked imported
      {
        id: 'open-1',
        entryDate: '2026-10-01',
        createdAt: '2026-12-28T11:21:00.010Z',
        isOpeningBalance: true,
      },
    ];
    const detected = detectImportedTxIds(txs, []);
    expect(detected.size).toBe(6);
    expect(detected.has('manual-1')).toBe(false);
    expect(detected.has('open-1')).toBe(false);
  });

  it('computes exponential backoff delays capped at 30s', () => {
    expect(getRetryDelayMs(0)).toBe(2000);
    expect(getRetryDelayMs(1)).toBe(4000);
    expect(getRetryDelayMs(2)).toBe(8000);
    expect(getRetryDelayMs(3)).toBe(16000);
    expect(getRetryDelayMs(4)).toBe(30000);
    expect(getRetryDelayMs(10)).toBe(30000);
  });

  it('deduplicates repeated transaction IDs in queue so Postgres upsert never hits duplicate row error', () => {
    const queue: QueuedSyncItem[] = [
      { type: 'ADD_TRANSACTION', payload: { id: 'tx-dup', bookId: 'b1', amountPaise: 100 } },
      { type: 'ADD_TRANSACTION', payload: { id: 'tx-dup', bookId: 'b1', amountPaise: 200 } },
      { type: 'ADD_TRANSACTION', payload: { id: 'tx-uniq', bookId: 'b1', amountPaise: 300 } },
    ];
    const coalesced = coalesceSyncQueue(queue, 200, 250);
    expect(coalesced).toHaveLength(1);
    const txs = (coalesced[0].payload as { transactions: Array<{ id: string; amountPaise: number }> }).transactions;
    expect(txs).toHaveLength(2);
    expect(txs.find((t) => t.id === 'tx-dup')?.amountPaise).toBe(200);
  });

  it('places IMPORT_OLD_ENTRIES audit log and opening-balance purge only on the final chunk', () => {
    const newTransactions = Array.from({ length: 500 }, (_, i) => ({
      id: `imp-tx-${i}`,
      partyId: 'p1',
      amountPaise: 1000,
      entryDate: '2026-10-01',
    }));
    const coalesced = coalesceSyncQueue(
      [
        {
          type: 'IMPORT_OLD_ENTRIES',
          payload: {
            bookId: 'b1',
            newParties: [],
            removedOpeningTxIds: ['open-1'],
            newTransactions,
          },
          audit: { action: 'OLD_ENTRIES_IMPORTED' },
        },
      ],
      200,
      250
    );
    expect(coalesced).toHaveLength(2);
    expect(coalesced[0].audit).toBeUndefined();
    expect((coalesced[0].payload as { removedOpeningTxIds: string[] }).removedOpeningTxIds).toEqual([]);
    expect(coalesced[1].audit).toEqual({ action: 'OLD_ENTRIES_IMPORTED' });
    expect((coalesced[1].payload as { removedOpeningTxIds: string[] }).removedOpeningTxIds).toEqual(['open-1']);
  });
});
