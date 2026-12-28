import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useUdhaarStore } from './useUdhaarStore';
import { hashCsvText } from '@/lib/csvImport';
import { LEGACY_RESCUE_KEY, readIdbRaw, writeIdbRaw } from '@/lib/idbStorage';

function makeCsv(rows: Array<[string, string, string, number, number]>): string {
  const header = 'Date,CustomerName,Note,YouGave,YouGot';
  const body = rows.map((r) => `${r[0]},${r[1]},${r[2]},${r[3]},${r[4]}`).join('\n');
  return `${header}\n${body}`;
}

describe('useUdhaarStore CSV import duplicate guard & batch resilience', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    useUdhaarStore.setState({
      parties: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          bookId: 'book-pgs',
          type: 'customer',
          name: 'Ramesh Kumar',
          phone: '9876543210',
          reminderOptOut: false,
          publicToken: '11111111-1111-4111-8111-111111111111',
        },
      ],
      transactions: [],
      adjustments: [],
      auditLogs: [],
      purgedPartyIds: [],
      purgedTxIds: [],
      importedCsvHashes: [],
      csvImportProgress: null,
      hasLocalHydrated: true,
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('does NOT set duplicate file hash guard when upload fails, allowing retry of the same CSV', async () => {
    const csv = makeCsv([
      ['2026-10-01', 'Ramesh Kumar', 'Bill 1', 100, 0],
      ['2026-10-02', 'Ramesh Kumar', 'Bill 2', 200, 0],
    ]);

    // Simulate all fetch attempts failing with 500
    globalThis.fetch = vi.fn(async () => {
      return new Response(JSON.stringify({ error: 'Temporary server error' }), { status: 500 });
    }) as typeof fetch;

    const failRes = await useUdhaarStore
      .getState()
      .importOldEntriesFromCsv(csv, 'entries-16.csv');

    expect(failRes.ok).toBe(false);
    expect(useUdhaarStore.getState().importedCsvHashes).toEqual([]);
    expect(useUdhaarStore.getState().transactions).toHaveLength(0);
    expect(useUdhaarStore.getState().csvImportProgress).toBeNull();

    // Now server recovers — retrying exact same entries-16.csv succeeds AND sets guard only now
    globalThis.fetch = vi.fn(async () => {
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    const okRes = await useUdhaarStore
      .getState()
      .importOldEntriesFromCsv(csv, 'entries-16.csv');

    expect(okRes.ok).toBe(true);
    expect(okRes.importedCount).toBe(2);
    expect(useUdhaarStore.getState().importedCsvHashes).toEqual([hashCsvText(csv)]);
    expect(useUdhaarStore.getState().transactions).toHaveLength(2);
  }, 15000);

  it('retries only remaining chunks after partial batch failure without premature duplicate guard', async () => {
    const rows: Array<[string, string, string, number, number]> = Array.from(
      { length: 300 },
      (_, i) => ['2026-10-05', 'Ramesh Kumar', `Item ${i + 1}`, 50, 0]
    );
    const csv = makeCsv(rows);

    let batchCalls = 0;
    // Batch 1 (250 entries) succeeds; Batch 2 (50 entries) fails across all 3 attempts
    globalThis.fetch = vi.fn(async (_url, init) => {
      batchCalls += 1;
      const body = JSON.parse(String(init?.body ?? '{}'));
      const count = body?.payload?.newTransactions?.length ?? 0;
      if (count === 250) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: 'Timeout' }), { status: 504 });
    }) as typeof fetch;

    const partialRes = await useUdhaarStore
      .getState()
      .importOldEntriesFromCsv(csv, 'entries-16.csv');

    expect(partialRes.ok).toBe(false);
    expect(partialRes.importedCount).toBe(250);
    expect(batchCalls).toBe(4); // 1 success + 3 failed attempts for batch 2
    // Guard MUST NOT be set yet!
    expect(useUdhaarStore.getState().importedCsvHashes).toEqual([]);
    // Only batch 1's 250 rows are locally recorded
    expect(useUdhaarStore.getState().transactions).toHaveLength(250);

    // Retry when server works: uploads ONLY remaining 50 entries and sets duplicate guard at end
    const uploadedBatches: number[] = [];
    globalThis.fetch = vi.fn(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      uploadedBatches.push(body?.payload?.newTransactions?.length ?? 0);
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    const retryRes = await useUdhaarStore
      .getState()
      .importOldEntriesFromCsv(csv, 'entries-16.csv');

    expect(retryRes.ok).toBe(true);
    expect(retryRes.importedCount).toBe(50);
    expect(retryRes.skippedDuplicates).toBe(250);
    expect(uploadedBatches).toEqual([50]);
    expect(useUdhaarStore.getState().transactions).toHaveLength(300);
    expect(useUdhaarStore.getState().importedCsvHashes).toEqual([hashCsvText(csv)]);
  }, 15000);

  it('clears stale pre-v2 optimistic file hashes on persist merge while keeping parties and transactions intact', () => {
    const merge = useUdhaarStore.persist.getOptions().merge;
    expect(merge).toBeDefined();
    const merged = merge!(
      {
        importedCsvHashes: ['stale-entries-16-hash'],
        parties: [
          {
            id: '11111111-1111-4111-8111-111111111111',
            bookId: 'book-pgs',
            type: 'customer',
            name: 'Ramesh Kumar',
            phone: '9876543210',
            reminderOptOut: false,
            publicToken: '11111111-1111-4111-8111-111111111111',
          },
        ],
        transactions: [],
      } as unknown as ReturnType<typeof useUdhaarStore.getState>,
      useUdhaarStore.getState()
    );

    expect(merged.importedCsvHashes).toEqual([]);
    expect(merged.csvImportGuardVersion).toBe(2);
    expect(merged.parties).toHaveLength(1);
    expect(merged.parties[0].name).toBe('Ramesh Kumar');
  });

  it('syncs unsynced legacy rescue entries to server BEFORE clearing rescue storage and reaches 0 pending', async () => {
    const rescuePartyId = '22222222-2222-4222-8222-222222222222';
    const rescueTxId = '33333333-3333-4333-8333-333333333333';
    const originalWindow = globalThis.window;

    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: {
          getItem: vi.fn(() => null),
          setItem: vi.fn(),
          removeItem: vi.fn(),
        },
      },
      configurable: true,
      writable: true,
    });

    try {
      await writeIdbRaw(
        LEGACY_RESCUE_KEY,
        JSON.stringify({
          state: {
            parties: [
              {
                id: rescuePartyId,
                bookId: 'book-pgs',
                type: 'customer',
                name: 'Chunk 16 Party',
                phone: '9876543210',
                reminderOptOut: false,
                publicToken: rescuePartyId,
              },
            ],
            transactions: [
              {
                id: rescueTxId,
                bookId: 'book-pgs',
                partyId: rescuePartyId,
                direction: 'gave',
                amountPaise: 50000,
                entryDate: '2026-10-10',
                dueDate: '2026-10-10',
                interestFreeTill: '2026-10-10',
                policySnapshot: { interestEnabled: false, ratePercent: 0, _isImported: true },
                isImported: true,
                isVoid: false,
                createdBy: 'Owner',
                createdAt: '2026-12-28T18:57:00.000Z',
              },
            ],
          },
        })
      );

      const uploadedTxIds: string[] = [];
      globalThis.fetch = vi.fn(async (input, init) => {
        const url = String(input);
        if (url.includes('/api/sync?idsOnly=1') || url.includes('/api/sync?light=1')) {
          return new Response(
            JSON.stringify({
              books: [{ id: 'book-pgs', name: 'Premium General Store', shop_name: 'Kathua Fresh' }],
              parties: [
                {
                  id: rescuePartyId,
                  book_id: 'book-pgs',
                  type: 'customer',
                  name: 'Chunk 16 Party',
                  phone: '9876543210',
                },
              ],
              transactions: [],
              txIds: [],
              purgedTxIds: [],
              adjustments: [],
              totalTransactions: 0,
              hasMoreTransactions: false,
            }),
            { status: 200 }
          );
        }
        if (url.endsWith('/api/sync') && init?.method === 'POST') {
          const body = JSON.parse(String(init.body ?? '{}'));
          for (const tx of body?.payload?.transactions ?? []) {
            uploadedTxIds.push(tx.id);
          }
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (url.includes('/api/sync?audit=1')) {
          return new Response(JSON.stringify({ auditLogs: [] }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch;

      await useUdhaarStore.getState().hydrateFromServer(true);

      expect(uploadedTxIds).toContain(rescueTxId);
      expect(await readIdbRaw(LEGACY_RESCUE_KEY)).toBeNull();
      expect(useUdhaarStore.getState().syncStatus).toBe('connected');
      expect(useUdhaarStore.getState().syncError).toBeNull();
      expect(useUdhaarStore.getState().pendingSyncCount).toBe(0);
    } finally {
      Object.defineProperty(globalThis, 'window', {
        value: originalWindow,
        configurable: true,
        writable: true,
      });
    }
  });

  it('skips queued entries already present on server and batches remaining entries in 300-row chunks with progress', async () => {
    const pId = '22222222-2222-4222-8222-222222222222';
    useUdhaarStore.setState({ parties: [] });
    const originalWindow = globalThis.window;
    const lsMap = new Map<string, string>();
    const serverIds = Array.from({ length: 100 }, (_, i) => `44444444-4444-4444-8444-${String(i).padStart(12, '0')}`);
    const newIds = Array.from({ length: 350 }, (_, i) => `55555555-5555-4555-8555-${String(i).padStart(12, '0')}`);

    const queuedItems = [...serverIds, ...newIds].map((id) => ({
      type: 'ADD_TRANSACTION',
      payload: {
        id,
        bookId: 'book-pgs',
        partyId: pId,
        direction: 'gave',
        amountPaise: 1000,
        entryDate: '2026-10-10',
      },
    }));
    lsMap.set('udhaar_offline_queue', JSON.stringify(queuedItems));

    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: {
          getItem: vi.fn((k: string) => lsMap.get(k) ?? null),
          setItem: vi.fn((k: string, v: string) => {
            lsMap.set(k, v);
          }),
          removeItem: vi.fn((k: string) => {
            lsMap.delete(k);
          }),
        },
      },
      configurable: true,
      writable: true,
    });

    try {
      const postedBatchCounts: number[] = [];
      const postedTxIds = new Set<string>();
      globalThis.fetch = vi.fn(async (input, init) => {
        const url = String(input);
        if (url.includes('/api/sync?idsOnly=1') || url.includes('/api/sync?light=1')) {
          return new Response(
            JSON.stringify({
              books: [{ id: 'book-pgs', name: 'Premium General Store', shop_name: 'Kathua Fresh' }],
              parties: [
                {
                  id: pId,
                  book_id: 'book-pgs',
                  type: 'customer',
                  name: 'Party',
                  phone: '9876543210',
                },
              ],
              txIds: serverIds,
              purgedTxIds: [],
              adjustments: [],
              totalTransactions: serverIds.length,
              hasMoreTransactions: false,
            }),
            { status: 200 }
          );
        }
        if (url.endsWith('/api/sync') && init?.method === 'POST') {
          const body = JSON.parse(String(init.body ?? '{}'));
          if (body?.type === 'FETCH_TX_BY_IDS') {
            return new Response(
              JSON.stringify({
                ok: true,
                transactions: serverIds.map((id) => ({
                  id,
                  book_id: 'book-pgs',
                  party_id: pId,
                  direction: 'gave',
                  amount_paise: 1000,
                  entry_date: '2026-10-10',
                  created_at: '2026-12-28T18:57:00.000Z',
                })),
              }),
              { status: 200 }
            );
          }
          const txs = body?.payload?.transactions ?? [];
          postedBatchCounts.push(txs.length);
          for (const t of txs) postedTxIds.add(t.id);
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify({ auditLogs: [] }), { status: 200 });
      }) as typeof fetch;

      await useUdhaarStore.getState().hydrateFromServer(true);

      // 350 missing sent in 300 + 50 batches; 100 already-on-server entries NEVER re-sent
      expect(postedBatchCounts).toEqual([300, 50]);
      for (const sid of serverIds) expect(postedTxIds.has(sid)).toBe(false);
      expect(postedTxIds.size).toBe(350);
      expect(useUdhaarStore.getState().syncStatus).toBe('connected');
      expect(useUdhaarStore.getState().syncProgress).toBeNull();
      expect(useUdhaarStore.getState().pendingSyncCount).toBe(0);
    } finally {
      Object.defineProperty(globalThis, 'window', {
        value: originalWindow,
        configurable: true,
        writable: true,
      });
    }
  });

  it('never hangs on Syncing forever — aborts with visible error message on timeout', async () => {
    vi.useFakeTimers();
    try {
      globalThis.fetch = vi.fn((_url, init) => {
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('Aborted');
            err.name = 'AbortError';
            reject(err);
          });
        });
      }) as typeof fetch;

      const syncPromise = useUdhaarStore.getState().hydrateFromServer(true);
      await vi.advanceTimersByTimeAsync(15_500);
      await syncPromise;

      expect(useUdhaarStore.getState().syncStatus).toBe('error');
      expect(useUdhaarStore.getState().syncProgress).toBeNull();
      expect(useUdhaarStore.getState().syncError).toContain('timeout');
    } finally {
      vi.useRealTimers();
    }
  });

  it('forceBypassFlushAndReload flushes stuck queue in batches, clears local storage, reloads fresh server data, and reaches Synced', async () => {
    const pId = '22222222-2222-4222-8222-222222222222';
    const unsyncedTxId = '66666666-6666-4666-8666-666666666666';
    const serverOnlyTxId = '77777777-7777-4777-8777-777777777777';
    const originalWindow = globalThis.window;
    const lsMap = new Map<string, string>();
    lsMap.set(
      'udhaar_offline_queue',
      JSON.stringify([
        {
          type: 'ADD_TRANSACTION',
          payload: {
            id: unsyncedTxId,
            bookId: 'book-pgs',
            partyId: pId,
            direction: 'gave',
            amountPaise: 25000,
            entryDate: '2026-10-10',
          },
        },
      ])
    );
    lsMap.set('sb-auth-token', 'keep-login-token');

    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: {
          getItem: vi.fn((k: string) => lsMap.get(k) ?? null),
          setItem: vi.fn((k: string, v: string) => {
            lsMap.set(k, v);
          }),
          removeItem: vi.fn((k: string) => {
            lsMap.delete(k);
          }),
        },
      },
      configurable: true,
      writable: true,
    });

    try {
      const uploadedBatchTxIds: string[] = [];
      let serverHasUnsynced = false;
      globalThis.fetch = vi.fn(async (input, init) => {
        const url = String(input);
        if (url.includes('/api/sync?idsOnly=1')) {
          return new Response(
            JSON.stringify({
              books: [{ id: 'book-pgs', name: 'Premium General Store', shop_name: 'Kathua Fresh' }],
              parties: [
                {
                  id: pId,
                  book_id: 'book-pgs',
                  type: 'customer',
                  name: 'Active Party',
                  phone: '9876543210',
                },
              ],
              txIds: serverHasUnsynced ? [serverOnlyTxId, unsyncedTxId] : [serverOnlyTxId],
              purgedTxIds: [],
              adjustments: [],
              totalTransactions: serverHasUnsynced ? 2 : 1,
            }),
            { status: 200 }
          );
        }
        if (url.includes('/api/sync?light=1')) {
          return new Response(
            JSON.stringify({
              books: [{ id: 'book-pgs', name: 'Premium General Store', shop_name: 'Kathua Fresh' }],
              parties: [
                {
                  id: pId,
                  book_id: 'book-pgs',
                  type: 'customer',
                  name: 'Active Party',
                  phone: '9876543210',
                },
              ],
              transactions: [serverOnlyTxId, unsyncedTxId].map((id) => ({
                id,
                book_id: 'book-pgs',
                party_id: pId,
                direction: 'gave',
                amount_paise: 25000,
                entry_date: '2026-10-10',
                created_at: '2026-12-28T18:57:00.000Z',
              })),
              adjustments: [],
              totalTransactions: 2,
              hasMoreTransactions: false,
            }),
            { status: 200 }
          );
        }
        if (url.endsWith('/api/sync') && init?.method === 'POST') {
          const body = JSON.parse(String(init.body ?? '{}'));
          for (const tx of body?.payload?.transactions ?? []) {
            uploadedBatchTxIds.push(tx.id);
          }
          serverHasUnsynced = true;
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify({ auditLogs: [] }), { status: 200 });
      }) as typeof fetch;

      const res = await useUdhaarStore.getState().forceBypassFlushAndReload();

      expect(res.ok).toBe(true);
      expect(res.uploadedTxs).toBe(1);
      expect(uploadedBatchTxIds).toEqual([unsyncedTxId]);
      expect(lsMap.has('udhaar_offline_queue')).toBe(false);
      expect(lsMap.get('sb-auth-token')).toBe('keep-login-token');
      expect(useUdhaarStore.getState().parties).toHaveLength(1);
      expect(useUdhaarStore.getState().transactions).toHaveLength(2);
      expect(useUdhaarStore.getState().syncStatus).toBe('connected');
      expect(useUdhaarStore.getState().pendingSyncCount).toBe(0);
    } finally {
      Object.defineProperty(globalThis, 'window', {
        value: originalWindow,
        configurable: true,
        writable: true,
      });
    }
  });
});
