import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  idbPersistStorage,
  mergePersistedPayloads,
} from './idbStorage';

describe('idbPersistStorage quota safety & legacy localStorage merge', () => {
  const originalWindow = globalThis.window;

  afterEach(() => {
    Object.defineProperty(globalThis, 'window', {
      value: originalWindow,
      configurable: true,
      writable: true,
    });
    vi.restoreAllMocks();
  });

  it('never writes multi-MB ledger snapshot back to localStorage even if IndexedDB is unavailable', async () => {
    const setItemSpy = vi.fn(() => {
      throw new Error("Setting the value of 'udhaar_book_storage' exceeded the quota.");
    });
    const removeItemSpy = vi.fn();
    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: {
          getItem: vi.fn(() => null),
          setItem: setItemSpy,
          removeItem: removeItemSpy,
        },
      },
      configurable: true,
      writable: true,
    });

    await expect(
      idbPersistStorage.setItem('udhaar_book_storage', '{"state":{"transactions":[1,2,3]}}')
    ).resolves.toBeUndefined();

    expect(setItemSpy).not.toHaveBeenCalled();
    expect(await idbPersistStorage.getItem('udhaar_book_storage')).toBe(
      '{"state":{"transactions":[1,2,3]}}'
    );
  });

  it('merges legacy localStorage entries with existing IndexedDB snapshot without losing parties or entries', () => {
    const idbPayload = JSON.stringify({
      version: 0,
      state: {
        parties: [{ id: 'p-1', name: 'Old Party' }],
        transactions: [{ id: 'tx-1', partyId: 'p-1', amountPaise: 1000 }],
        purgedPartyIds: [],
        purgedTxIds: [],
      },
    });
    const legacyPayload = JSON.stringify({
      version: 0,
      state: {
        parties: [{ id: 'p-1', name: 'Old Party' }, { id: 'p-16', name: 'Chunk 16 Party' }],
        transactions: [
          { id: 'tx-1', partyId: 'p-1', amountPaise: 1000 },
          { id: 'tx-16', partyId: 'p-16', amountPaise: 50000 },
        ],
        purgedPartyIds: ['p-purged'],
        purgedTxIds: ['tx-purged'],
      },
    });

    const merged = JSON.parse(mergePersistedPayloads(idbPayload, legacyPayload));
    expect(merged.state.parties.map((p: { id: string }) => p.id)).toEqual(['p-1', 'p-16']);
    expect(merged.state.transactions.map((t: { id: string }) => t.id)).toEqual(['tx-1', 'tx-16']);
    expect(merged.state.purgedPartyIds).toEqual(['p-purged']);
    expect(merged.state.purgedTxIds).toEqual(['tx-purged']);
  });
});
