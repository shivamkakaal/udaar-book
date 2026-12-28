export interface QueuedSyncItem {
  type: string;
  payload: unknown;
  audit?: unknown;
}

export const SYNC_BACKOFF_DELAYS_MS = [2000, 4000, 8000, 16000, 30000] as const;

export function getRetryDelayMs(attempt: number): number {
  const idx = Math.max(0, Math.min(attempt, SYNC_BACKOFF_DELAYS_MS.length - 1));
  return SYNC_BACKOFF_DELAYS_MS[idx];
}

export function countSyncOperations(queue: QueuedSyncItem[]): number {
  let total = 0;
  for (const item of queue) {
    const p = (item.payload ?? {}) as Record<string, unknown>;
    if (item.type === 'BATCH_SYNC') {
      const partiesCount = Array.isArray(p.parties) ? p.parties.length : 0;
      const txsCount = Array.isArray(p.transactions) ? p.transactions.length : 0;
      const remCount = Array.isArray(p.removedOpeningTxIds) ? p.removedOpeningTxIds.length : 0;
      total += Math.max(1, partiesCount + txsCount + remCount);
    } else if (item.type === 'IMPORT_OLD_ENTRIES') {
      const partiesCount = Array.isArray(p.newParties) ? p.newParties.length : 0;
      const txsCount = Array.isArray(p.newTransactions) ? p.newTransactions.length : 0;
      const remCount = Array.isArray(p.removedOpeningTxIds) ? p.removedOpeningTxIds.length : 0;
      total += Math.max(1, partiesCount + txsCount + remCount);
    } else {
      total += 1;
    }
  }
  return total;
}

export function coalesceSyncQueue(
  queue: QueuedSyncItem[],
  partyChunkSize = 200,
  txChunkSize = 250
): QueuedSyncItem[] {
  if (queue.length === 0) return [];

  // If a RESTORE_BACKUP is present, discard older superseded mutations before the latest restore
  let lastRestoreIdx = -1;
  for (let i = queue.length - 1; i >= 0; i--) {
    if (queue[i].type === 'RESTORE_BACKUP') {
      lastRestoreIdx = i;
      break;
    }
  }
  const activeSlice = lastRestoreIdx >= 0 ? queue.slice(lastRestoreIdx) : queue;

  const result: QueuedSyncItem[] = [];
  let pendingParties: Array<{ bookId: string; data: Record<string, unknown> }> = [];
  let pendingTxs: Array<{ bookId: string; data: Record<string, unknown> }> = [];

  const flushBatchGroup = () => {
    if (pendingParties.length === 0 && pendingTxs.length === 0) return;

    // Group by bookId cleanly while deduplicating by id (latest wins) & uploading parties BEFORE transactions (FK safety)
    const partiesByBook = new Map<string, Map<string, Record<string, unknown>>>();
    for (const p of pendingParties) {
      const id = String(p.data.id ?? '');
      const map = partiesByBook.get(p.bookId) ?? new Map<string, Record<string, unknown>>();
      if (id) {
        map.set(id, p.data);
      } else {
        map.set(`__anon_${map.size}`, p.data);
      }
      partiesByBook.set(p.bookId, map);
    }
    for (const [bookId, map] of partiesByBook.entries()) {
      const list = Array.from(map.values());
      for (let i = 0; i < list.length; i += partyChunkSize) {
        result.push({
          type: 'BATCH_SYNC',
          payload: {
            bookId,
            parties: list.slice(i, i + partyChunkSize),
            transactions: [],
          },
        });
      }
    }

    const txsByBook = new Map<string, Map<string, Record<string, unknown>>>();
    for (const t of pendingTxs) {
      const id = String(t.data.id ?? '');
      const map = txsByBook.get(t.bookId) ?? new Map<string, Record<string, unknown>>();
      if (id) {
        map.set(id, t.data);
      } else {
        map.set(`__anon_${map.size}`, t.data);
      }
      txsByBook.set(t.bookId, map);
    }
    for (const [bookId, map] of txsByBook.entries()) {
      const list = Array.from(map.values());
      for (let i = 0; i < list.length; i += txChunkSize) {
        result.push({
          type: 'BATCH_SYNC',
          payload: {
            bookId,
            parties: [],
            transactions: list.slice(i, i + txChunkSize),
          },
        });
      }
    }

    pendingParties = [];
    pendingTxs = [];
  };

  for (const item of activeSlice) {
    if (item.type === 'ADD_PARTY' && item.payload && typeof item.payload === 'object') {
      const p = item.payload as Record<string, unknown>;
      pendingParties.push({ bookId: String(p.bookId || 'book-pgs'), data: p });
    } else if (item.type === 'ADD_TRANSACTION' && item.payload && typeof item.payload === 'object') {
      const t = item.payload as Record<string, unknown>;
      pendingTxs.push({ bookId: String(t.bookId || 'book-pgs'), data: t });
    } else if (item.type === 'IMPORT_OLD_ENTRIES' && item.payload && typeof item.payload === 'object') {
      flushBatchGroup();
      const p = item.payload as Record<string, unknown>;
      const bookId = String(p.bookId || 'book-pgs');
      const newParties = Array.isArray(p.newParties) ? (p.newParties as Record<string, unknown>[]) : [];
      const removedOpeningTxIds = Array.isArray(p.removedOpeningTxIds) ? p.removedOpeningTxIds : [];
      const newTransactions = Array.isArray(p.newTransactions)
        ? (p.newTransactions as Record<string, unknown>[])
        : [];

      if (newParties.length <= partyChunkSize && newTransactions.length <= txChunkSize) {
        result.push(item);
      } else {
        for (let i = 0; i < newParties.length; i += partyChunkSize) {
          result.push({
            type: 'IMPORT_OLD_ENTRIES',
            payload: {
              bookId,
              newParties: newParties.slice(i, i + partyChunkSize),
              removedOpeningTxIds: [],
              newTransactions: [],
            },
          });
        }
        if (newTransactions.length === 0 && removedOpeningTxIds.length > 0) {
          result.push({
            type: 'IMPORT_OLD_ENTRIES',
            payload: {
              bookId,
              newParties: [],
              removedOpeningTxIds,
              newTransactions: [],
            },
            ...(item.audit ? { audit: item.audit } : {}),
          });
        }
        for (let i = 0; i < newTransactions.length; i += txChunkSize) {
          const isLastTxChunk = i + txChunkSize >= newTransactions.length;
          result.push({
            type: 'IMPORT_OLD_ENTRIES',
            payload: {
              bookId,
              newParties: [],
              removedOpeningTxIds: isLastTxChunk ? removedOpeningTxIds : [],
              newTransactions: newTransactions.slice(i, i + txChunkSize),
            },
            ...(isLastTxChunk && item.audit ? { audit: item.audit } : {}),
          });
        }
      }
    } else {
      flushBatchGroup();
      result.push(item);
    }
  }

  flushBatchGroup();
  return result;
}

export function detectImportedTxIds(
  transactions: Array<{
    id: string;
    entryDate: string;
    createdAt: string;
    isOpeningBalance?: boolean;
    isImported?: boolean;
    policySnapshot?: { _isImported?: boolean };
  }>,
  auditLogs: Array<{ action: string; createdAt: string }>
): Set<string> {
  const importedIds = new Set<string>();
  const auditTimes = auditLogs
    .filter((l) => l.action === 'OLD_ENTRIES_IMPORTED')
    .map((l) => Date.parse(l.createdAt))
    .filter((ms) => Number.isFinite(ms));

  for (const tx of transactions) {
    if (tx.isImported || tx.policySnapshot?._isImported) {
      importedIds.add(tx.id);
      continue;
    }
    if (tx.isOpeningBalance) continue;
    const txMs = Date.parse(tx.createdAt);
    if (!Number.isFinite(txMs)) continue;
    for (const aMs of auditTimes) {
      if (txMs >= aMs - 30000 && txMs <= aMs + 30000) {
        importedIds.add(tx.id);
        break;
      }
    }
  }

  // Fallback burst detection (even if audit logs aren't present yet):
  // >= 5 non-opening entries created within a 2.5s step burst where >= 1 entry is backdated.
  const sorted = [...transactions]
    .filter((t) => !t.isOpeningBalance && !importedIds.has(t.id))
    .map((t) => ({ t, ms: Date.parse(t.createdAt) }))
    .filter((x) => Number.isFinite(x.ms))
    .sort((a, b) => a.ms - b.ms);

  let start = 0;
  while (start < sorted.length) {
    let end = start;
    while (end + 1 < sorted.length && sorted[end + 1].ms - sorted[end].ms <= 2500) {
      end += 1;
    }
    const count = end - start + 1;
    if (count >= 5) {
      const hasBackdated = sorted
        .slice(start, end + 1)
        .some(({ t }) => t.entryDate < t.createdAt.slice(0, 10));
      if (hasBackdated) {
        for (let i = start; i <= end; i++) {
          importedIds.add(sorted[i].t.id);
        }
      }
    }
    start = end + 1;
  }

  return importedIds;
}
