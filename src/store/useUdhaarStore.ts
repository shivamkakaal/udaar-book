import { create } from 'zustand';
import { PersistStorage, StorageValue, persist } from 'zustand/middleware';
import {
  idbPersistStorage,
  IDB_QUEUE_KEY,
  LEGACY_RESCUE_KEY,
  readIdbRaw,
  removeIdbRaw,
  safeLocalRemove,
  writeIdbRaw,
} from '@/lib/idbStorage';
import {
  computeInterestFreeTill,
  computeLedgerInterest,
  diffDays,
} from '@/lib/interest/engine';
import {
  CreditEntry,
  InterestPolicySnapshot,
  PaymentEvent,
  WaiverEvent,
} from '@/lib/interest/types';
import {
  todayIST,
  isValidPromiseDate,
  MessageLanguage,
  MessageChannel,
  DEFAULT_UPI_ID,
  resolveUpiId,
} from '@/lib/format';
import {
  parseOldEntriesCsv,
  planOldEntriesImport,
  normalizePartyNameKey,
} from '@/lib/csvImport';
import {
  QueuedSyncItem,
  coalesceSyncQueue,
  countSyncOperations,
  detectImportedTxIds,
} from '@/lib/syncHelpers';

export type UserRole = 'owner' | 'manager' | 'staff' | 'ca';
export type PartySortBy = 'recent' | 'highest' | 'least' | 'name' | 'oldest';

export interface ReminderSchedule {
  beforeDueDays: number;
  onDueDate: boolean;
  overdueIntervals: number[];
  smsFallback: boolean;
}

export interface Book {
  id: string;
  name: string;
  shopName: string;
  upiId: string;
  phone: string;
  defaultPolicy: InterestPolicySnapshot;
  managerWaiverLimitPaise: number;
  reminderSchedule?: ReminderSchedule;
}

export interface Party {
  id: string;
  bookId: string;
  type: 'customer' | 'supplier';
  name: string;
  phone: string;
  address?: string;
  gstin?: string;
  notes?: string;
  creditLimitPaise?: number;
  interestOverride?: Partial<InterestPolicySnapshot> | null;
  reminderOptOut: boolean;
  messageLanguage?: MessageLanguage;
  publicToken: string;
  promiseDate?: string;
  dueDate?: string;
  guarantorName?: string;
  guarantorPhone?: string;
  isArchived?: boolean;
  isDeleted?: boolean;
  createdAt?: string;
}

export interface Transaction {
  id: string;
  bookId: string;
  partyId: string;
  direction: 'gave' | 'got';
  amountPaise: number;
  entryDate: string;
  dueDate: string;
  interestFreeTill: string;
  policySnapshot: InterestPolicySnapshot;
  note?: string;
  billPhotoUrl?: string;
  voiceNoteUrl?: string;
  paymentMode?: 'cash' | 'upi' | 'bank';
  isOpeningBalance?: boolean;
  isImported?: boolean;
  isVoid: boolean;
  voidReason?: string;
  archivedFromUi?: boolean;
  createdBy: string;
  createdAt: string;
}

export interface Adjustment {
  id: string;
  bookId: string;
  partyId: string;
  transactionId: string;
  type: 'waiver' | 'settlement_discount';
  amountPaise: number;
  date: string;
  reason: string;
  createdBy: string;
}

export interface CashbookEntry {
  id: string;
  bookId: string;
  date: string;
  kind: 'in' | 'out' | 'expense';
  amountPaise: number;
  mode: 'cash' | 'online';
  category?: string;
  note?: string;
  linkedTxId?: string;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  bookId: string;
  actorName: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  createdAt: string;
}

export interface PartyBalanceSummary {
  principalPaise: number;
  interestPaise: number;
  totalDuePaise: number;
  isOverdue: boolean;
  nextDueDate: string | null;
  isOverLimit: boolean;
}

export function resolvePartyPolicy(
  bookPolicy: InterestPolicySnapshot,
  partyOverride?: Partial<InterestPolicySnapshot> | null
): InterestPolicySnapshot {
  const interestEnabled = partyOverride?.interestEnabled ?? bookPolicy.interestEnabled;
  if (!interestEnabled) {
    return {
      ...bookPolicy,
      interestEnabled: false,
    };
  }
  return {
    ...bookPolicy,
    ...partyOverride,
    interestEnabled: true,
  };
}

export function resolveEffectiveTxPolicy(
  tx: Pick<Transaction, 'isOpeningBalance' | 'isImported' | 'policySnapshot'>,
  bookPolicy: InterestPolicySnapshot,
  partyOverride?: Partial<InterestPolicySnapshot> | null
): InterestPolicySnapshot {
  if (tx.isImported || tx.policySnapshot?._isImported) {
    return {
      ...tx.policySnapshot,
      interestEnabled: false,
      ratePercent: 0,
      _isImported: true,
    };
  }
  if (tx.isOpeningBalance) {
    return resolvePartyPolicy(bookPolicy, partyOverride);
  }
  return tx.policySnapshot;
}

export function computePartyBalanceFromData(
  party: Party,
  bookDefaultPolicy: InterestPolicySnapshot,
  activeTxs: Transaction[],
  partyAdjustments: Adjustment[],
  asOfDate: string = todayIST()
): PartyBalanceSummary {
  const creditDir = party.type === 'customer' ? 'gave' : 'got';
  const paymentDir = party.type === 'customer' ? 'got' : 'gave';

  const creditEntries: CreditEntry[] = [];
  const paymentEvents: PaymentEvent[] = [];

  for (const t of activeTxs) {
    if (t.isVoid || t.archivedFromUi) continue;
    if (t.direction === creditDir) {
      const effPolicy = resolveEffectiveTxPolicy(t, bookDefaultPolicy, party.interestOverride);
      const effInterestFreeTill = t.isOpeningBalance
        ? computeInterestFreeTill(t.entryDate, t.dueDate, effPolicy)
        : t.interestFreeTill;
      creditEntries.push({
        id: t.id,
        principalPaise: t.amountPaise,
        entryDate: t.entryDate,
        dueDate: t.dueDate,
        interestFreeTill: effInterestFreeTill,
        policy: effPolicy,
      });
    } else if (t.direction === paymentDir) {
      paymentEvents.push({
        id: t.id,
        date: t.entryDate,
        amountPaise: t.amountPaise,
      });
    }
  }

  const waiverEvents: WaiverEvent[] = partyAdjustments.map((a) => ({
    id: a.id,
    date: a.date,
    entryId: a.transactionId,
    amountPaise: a.amountPaise,
    type: a.type,
    reason: a.reason,
  }));

  const ledgerStates = computeLedgerInterest(creditEntries, paymentEvents, waiverEvents, asOfDate);

  const principalPaise = Math.max(
    0,
    ledgerStates.reduce((sum, st) => sum + Math.max(0, st.outstandingPrincipalPaise), 0)
  );
  const interestPaise = Math.max(
    0,
    ledgerStates.reduce((sum, st) => sum + Math.max(0, st.netInterestPaise), 0)
  );
  const totalDuePaise = principalPaise + interestPaise;

  const openDueDates: string[] = [];
  const openCreditDates: string[] = [];
  for (let idx = 0; idx < creditEntries.length; idx++) {
    if (ledgerStates[idx].outstandingPrincipalPaise > 0) {
      openDueDates.push(creditEntries[idx].dueDate);
      openCreditDates.push(creditEntries[idx].entryDate);
    }
  }
  openDueDates.sort();
  openCreditDates.sort();

  const nextDueDate = party.dueDate || openDueDates[0] || null;
  const oldestUnpaidDate = openCreditDates[0] ?? null;
  const oldestPendingDays =
    oldestUnpaidDate && totalDuePaise > 0
      ? Math.max(0, diffDays(oldestUnpaidDate, asOfDate))
      : 0;
  const isOverdue =
    totalDuePaise > 0 &&
    ((nextDueDate !== null && nextDueDate < asOfDate) ||
      (party.type === 'customer' && oldestPendingDays >= 16));
  const isOverLimit =
    party.creditLimitPaise !== undefined &&
    party.creditLimitPaise > 0 &&
    totalDuePaise > party.creditLimitPaise;

  return {
    principalPaise,
    interestPaise,
    totalDuePaise,
    isOverdue,
    nextDueDate,
    isOverLimit,
  };
}

const DEFAULT_POLICY: InterestPolicySnapshot = {
  interestEnabled: true,
  graceValue: 30,
  graceUnit: 'days',
  graceFrom: 'entry_date',
  ratePercent: 3,
  ratePeriod: 'monthly',
  interestType: 'simple',
  capType: 'percent_of_principal',
  capValue: 50,
  minInterestPaise: 0,
  allocationRule: 'interest_first',
};

const DEFAULT_REMINDER_SCHEDULE: ReminderSchedule = {
  beforeDueDays: 3,
  onDueDate: true,
  overdueIntervals: [15, 30, 60],
  smsFallback: true,
};

const INITIAL_BOOKS: Book[] = [
  {
    id: 'book-pgs',
    name: 'Premium General Store',
    shopName: 'Premium General Store, Kathua',
    upiId: DEFAULT_UPI_ID,
    phone: '9876543210',
    defaultPolicy: DEFAULT_POLICY,
    managerWaiverLimitPaise: 500_00,
    reminderSchedule: DEFAULT_REMINDER_SCHEDULE,
  },
];

const DEFAULT_EXPENSE_CATEGORIES = [
  'Kiraya',
  'Bijli',
  'Staff Salary',
  'Transport',
  'Packaging',
  'Other',
];

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(val: unknown): val is string {
  return typeof val === 'string' && UUID_REGEX.test(val);
}

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function parsePartyTags(tags: unknown): {
  gstin?: string;
  dueDate?: string;
  promiseDate?: string;
  messageLanguage?: MessageLanguage;
  hasDeletedTag?: boolean;
  hasArchivedTag?: boolean;
} {
  if (!Array.isArray(tags)) return {};
  let gstin: string | undefined;
  let dueDate: string | undefined;
  let promiseDate: string | undefined;
  let messageLanguage: MessageLanguage | undefined;
  let hasDeletedTag = false;
  let hasArchivedTag = false;
  for (const t of tags) {
    if (typeof t !== 'string') continue;
    if (t.startsWith('gstin:')) gstin = t.slice(6);
    else if (t.startsWith('due:')) dueDate = t.slice(4);
    else if (t.startsWith('promise:')) {
      const cand = t.slice(8).trim();
      if (isValidPromiseDate(cand)) promiseDate = cand;
    }
    else if (t.startsWith('lang:')) {
      const l = t.slice(5);
      if (l === 'english' || l === 'hindi' || l === 'hinglish') {
        messageLanguage = l;
      }
    } else if (t === 'deleted_to_bin') {
      hasDeletedTag = true;
    } else if (t === 'archived_only') {
      hasArchivedTag = true;
    }
  }
  return { gstin, dueDate, promiseDate, messageLanguage, hasDeletedTag, hasArchivedTag };
}

export interface CsvImportProgress {
  fileName: string;
  doneChunks: number;
  totalChunks: number;
  doneEntries: number;
  totalEntries: number;
  phase: 'uploading' | 'applying';
}

export interface OldEntriesImportResult {
  ok: boolean;
  importedCount: number;
  matchedPartiesCount: number;
  newPartiesCount: number;
  removedOpeningCount: number;
  skippedDuplicates: number;
  error?: string;
}

export interface SyncProgress {
  phase: 'downloading' | 'uploading';
  sent: number;
  total: number;
  remaining: number;
  batchDone?: number;
  batchTotal?: number;
  label: string;
}

const CSV_IMPORT_GUARD_VERSION = 2;
const SYNC_TOTAL_TIMEOUT_MS = 30_000;
const SYNC_REQUEST_TIMEOUT_MS = 15_000;
const ADDITIVE_QUEUE_TYPES = new Set([
  'ADD_PARTY',
  'ADD_TRANSACTION',
  'BATCH_SYNC',
  'IMPORT_OLD_ENTRIES',
]);

interface UdhaarState {
  books: Book[];
  activeBookId: string;
  currentRole: UserRole;
  parties: Party[];
  transactions: Transaction[];
  adjustments: Adjustment[];
  cashbookEntries: CashbookEntry[];
  expenseCategories: string[];
  auditLogs: AuditLog[];
  purgedPartyIds: string[];
  purgedTxIds: string[];
  importedCsvHashes: string[];
  csvImportGuardVersion: number;
  hasLocalHydrated: boolean;
  csvImportProgress: CsvImportProgress | null;
  syncProgress: SyncProgress | null;
  lastServerTxUpdatedAt: string | null;
  isHydrated: boolean;
  syncStatus: 'connected' | 'offline' | 'syncing' | 'error';
  syncError: string | null;
  syncJustCompleted: boolean;
  lastSyncAt: string | null;
  pendingSyncCount: number;
  isModalOpen: boolean;
  autoSendMessage: boolean;
  autoSendDefaultV5?: boolean;
  messageChannel: MessageChannel;
  partySortBy: PartySortBy;

  setModalOpen: (open: boolean) => void;
  setMessageSettings: (settings: { autoSendMessage: boolean; messageChannel: MessageChannel }) => void;
  setPartySortBy: (sort: PartySortBy) => void;
  hydrateFromServer: (force?: boolean) => Promise<void>;
  syncNow: () => Promise<void>;
  forceBypassFlushAndReload: () => Promise<{
    ok: boolean;
    uploadedParties: number;
    uploadedTxs: number;
    error?: string;
  }>;
  setActiveBook: (bookId: string) => void;
  setRole: (role: UserRole) => void;
  addBook: (book: Omit<Book, 'id'>) => string;
  updateBookPolicy: (bookId: string, policy: InterestPolicySnapshot, upiId?: string) => void;
  updateReminderSchedule: (bookId: string, schedule: ReminderSchedule) => void;
  addParty: (
    party: Omit<Party, 'id' | 'publicToken'> & {
      openingBalancePaise?: number;
      openingDirection?: 'gave' | 'got';
    }
  ) => string;
  bulkImportParties: (
    rows: Array<{
      name: string;
      phone: string;
      type: 'customer' | 'supplier';
      openingBalancePaise?: number;
      openingDirection?: 'gave' | 'got';
      address?: string;
      gstin?: string;
    }>
  ) => number;
  importOldEntriesFromCsv: (
    csvText: string,
    fileName?: string
  ) => Promise<OldEntriesImportResult>;
  restoreFromBackup: (backup: {
    books?: Book[];
    parties: Party[];
    transactions: Transaction[];
    adjustments?: Adjustment[];
  }) => Promise<{ ok: boolean; error?: string }>;
  editParty: (
    partyId: string,
    updates: {
      name: string;
      phone: string;
      address?: string;
      gstin?: string;
      dueDate?: string;
      creditLimitPaise?: number;
      interestOverride?: Partial<InterestPolicySnapshot> | null;
      messageLanguage?: MessageLanguage;
    }
  ) => void;
  deleteParty: (partyId: string) => void;
  archiveParty: (partyId: string, archived: boolean) => void;
  restoreParty: (partyId: string) => void;
  purgeParty: (partyId: string) => void;
  logReminder: (
    bookId: string,
    partyId: string,
    partyName: string,
    channel: MessageChannel,
    kind?: 'reminder' | 'entry' | 'share'
  ) => void;
  confirmMessageSent: (logId: string) => void;
  setPromiseDate: (partyId: string, promiseDate: string) => void;
  addTransaction: (tx: {
    bookId: string;
    partyId: string;
    direction: 'gave' | 'got';
    amountPaise: number;
    entryDate: string;
    dueDate?: string;
    note?: string;
    billPhotoUrl?: string;
    voiceNoteUrl?: string;
    paymentMode?: 'cash' | 'upi' | 'bank';
    isOpeningBalance?: boolean;
  }) => Transaction;
  voidTransaction: (txId: string, reason: string) => void;
  restoreTransaction: (txId: string) => void;
  permanentDeleteTransaction: (txId: string) => void;
  purgeTransaction: (txId: string) => void;
  editTransaction: (
    txId: string,
    updates: { amountPaise: number; entryDate: string; note?: string; billPhotoUrl?: string }
  ) => void;
  addWaiver: (adj: Omit<Adjustment, 'id'>) => void;
  addCashbookEntry: (entry: Omit<CashbookEntry, 'id' | 'createdAt'>) => void;
  deleteCashbookEntry: (id: string) => void;
  addExpenseCategory: (category: string) => void;
  getPartyBalance: (partyId: string, asOfDate?: string) => PartyBalanceSummary;
}

const OFFLINE_QUEUE_KEY = 'udhaar_offline_queue';
const MAX_LOCAL_AUDIT_LOGS = 120;

let isFlushingQueue = false;
let isHydrating = false;
let hydrateStartedAt = 0;
let lastHydrateSuccessAt = 0;
let syncEpoch = 0;
let activeHydrateController: AbortController | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryAttempt = 0;
const inFlightSyncPromises = new Set<Promise<void>>();
let inFlightOpsCount = 0;

function clearRetryTimer(resetAttempt = false) {
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  if (resetAttempt) {
    retryAttempt = 0;
  }
}

function markImportedTransactions(txs: Transaction[], auditLogs: AuditLog[]): Transaction[] {
  if (txs.length === 0) return txs;
  const importedIds = detectImportedTxIds(txs, auditLogs);
  if (importedIds.size === 0) return txs;
  let changed = false;
  const next = txs.map((t) => {
    if (!importedIds.has(t.id)) return t;
    const alreadyClean =
      t.isImported &&
      t.policySnapshot?._isImported === true &&
      t.policySnapshot?.interestEnabled === false &&
      t.policySnapshot?.ratePercent === 0;
    if (alreadyClean) return t;
    changed = true;
    return {
      ...t,
      isImported: true,
      policySnapshot: {
        ...t.policySnapshot,
        interestEnabled: false,
        ratePercent: 0,
        _isImported: true,
      },
    };
  });
  return changed ? next : txs;
}

let idbOverflowQueueCache: QueuedSyncItem[] = [];

export function readOfflineQueue(): QueuedSyncItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return idbOverflowQueueCache;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : idbOverflowQueueCache;
  } catch {
    return idbOverflowQueueCache;
  }
}

async function readAllOfflineQueue(): Promise<QueuedSyncItem[]> {
  if (typeof window === 'undefined') return [];
  const lsQueue = (() => {
    try {
      const raw = window.localStorage.getItem(OFFLINE_QUEUE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as QueuedSyncItem[]) : [];
    } catch {
      return [];
    }
  })();
  const idbRaw = await readIdbRaw(IDB_QUEUE_KEY);
  let idbQueue: QueuedSyncItem[] = [];
  if (idbRaw) {
    try {
      const parsed = JSON.parse(idbRaw);
      if (Array.isArray(parsed)) idbQueue = parsed as QueuedSyncItem[];
    } catch {
      // ignore corrupted queue
    }
  }
  if (idbQueue.length > 0 && lsQueue.length > 0) {
    return coalesceSyncQueue([...idbQueue, ...lsQueue], 200, 250);
  }
  return idbQueue.length > 0 ? idbQueue : lsQueue.length > 0 ? lsQueue : idbOverflowQueueCache;
}

function writeOfflineQueue(queue: QueuedSyncItem[]) {
  if (typeof window === 'undefined') return;
  if (queue.length === 0) {
    idbOverflowQueueCache = [];
    safeLocalRemove(OFFLINE_QUEUE_KEY);
    void removeIdbRaw(IDB_QUEUE_KEY);
    return;
  }
  const serialized = JSON.stringify(queue);
  if (serialized.length < 200_000) {
    try {
      window.localStorage.setItem(OFFLINE_QUEUE_KEY, serialized);
      idbOverflowQueueCache = [];
      void removeIdbRaw(IDB_QUEUE_KEY);
      return;
    } catch {
      // Fall through to IndexedDB storage if localStorage quota is tight
    }
  }
  idbOverflowQueueCache = queue;
  safeLocalRemove(OFFLINE_QUEUE_KEY);
  void writeIdbRaw(IDB_QUEUE_KEY, serialized);
}

function normalizeAndCoalesceQueue(
  queue: QueuedSyncItem[],
  importedTxIds?: Set<string>,
  purgedPartyIds?: Set<string>,
  purgedTxIds?: Set<string>
): QueuedSyncItem[] {
  if (queue.length === 0) return [];
  const filtered = queue.filter((item) => {
    if (!item.payload || typeof item.payload !== 'object') return true;
    const p = item.payload as Record<string, unknown>;
    if (item.type === 'ADD_PARTY' && purgedPartyIds?.has(String(p.id ?? ''))) {
      return false;
    }
    if (item.type === 'ADD_TRANSACTION') {
      const txId = String(p.id ?? '');
      const partyId = String(p.partyId ?? '');
      if (purgedTxIds?.has(txId) || purgedPartyIds?.has(partyId) || !(Number(p.amountPaise) > 0)) {
        return false;
      }
    }
    return true;
  });

  const normalized =
    importedTxIds && importedTxIds.size > 0
      ? filtered.map((item) => {
          if (item.type === 'ADD_TRANSACTION' && item.payload && typeof item.payload === 'object') {
            const tx = item.payload as Transaction;
            if (importedTxIds.has(tx.id)) {
              return {
                ...item,
                payload: {
                  ...tx,
                  isImported: true,
                  policySnapshot: {
                    ...tx.policySnapshot,
                    interestEnabled: false,
                    ratePercent: 0,
                    _isImported: true,
                  },
                },
              };
            }
          }
          return item;
        })
      : filtered;
  return coalesceSyncQueue(normalized, 200, 250);
}

function currentPendingCount(): number {
  return countSyncOperations(readOfflineQueue()) + inFlightOpsCount;
}

function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function scheduleSyncRetry() {
  if (typeof window === 'undefined' || isBrowserOffline()) return;
  if (readOfflineQueue().length === 0) {
    clearRetryTimer(true);
    return;
  }
  if (retryTimer || retryAttempt >= 3) return;
  const delay = Math.min(30_000, 10_000 * (retryAttempt + 1));
  retryAttempt += 1;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (typeof navigator !== 'undefined' && navigator.onLine) {
      useUdhaarStore.getState().hydrateFromServer(true);
    }
  }, delay);
}

function enqueueSyncItem(item: QueuedSyncItem, reason?: string) {
  const existing = readOfflineQueue();
  existing.push(item);
  const coalesced = coalesceSyncQueue(existing, 200, 250);
  writeOfflineQueue(coalesced);
  const offline = isBrowserOffline();
  useUdhaarStore.setState({
    pendingSyncCount: countSyncOperations(coalesced) + inFlightOpsCount,
    syncStatus: offline ? 'offline' : reason ? 'error' : 'connected',
    syncError: offline ? null : reason ?? null,
    syncJustCompleted: false,
  });
  if (!offline) {
    scheduleSyncRetry();
  }
}

async function sendSyncItem(
  item: QueuedSyncItem,
  externalSignal?: AbortSignal
): Promise<{ ok: boolean; error?: string }> {
  if (isBrowserOffline()) {
    return { ok: false, error: 'Internet band hai (Offline)' };
  }
  const isBatch =
    item.type === 'BATCH_SYNC' ||
    item.type === 'IMPORT_OLD_ENTRIES' ||
    item.type === 'RESTORE_BACKUP';
  const timeoutMs = isBatch ? 25000 : 10000;
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch('/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item),
      signal: controller.signal,
    });
    if (!res.ok) {
      let msg = `Server error (${res.status})`;
      try {
        const j = await res.json();
        if (j?.error) msg = String(j.error);
      } catch {
        // ignore json parse error
      }
      return { ok: false, error: msg };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error && err.name === 'AbortError'
          ? 'Sync timeout — dobara koshish ho rahi hai'
          : err instanceof Error
          ? err.message
          : 'Network error',
    };
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

async function syncToServer(type: string, payload: unknown, audit?: unknown) {
  const item: QueuedSyncItem = { type, payload, audit };
  const ops = countSyncOperations([item]);
  const task = (async () => {
    const result = await sendSyncItem(item);
    if (!result.ok) {
      inFlightOpsCount = Math.max(0, inFlightOpsCount - ops);
      enqueueSyncItem(item, result.error);
    } else {
      inFlightOpsCount = Math.max(0, inFlightOpsCount - ops);
      const pending = countSyncOperations(readOfflineQueue()) + Math.max(0, inFlightOpsCount);
      if (pending === 0) clearRetryTimer(true);
      useUdhaarStore.setState({
        syncStatus: pending > 0 ? useUdhaarStore.getState().syncStatus : 'connected',
        syncError: null,
        lastSyncAt: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
        pendingSyncCount: pending,
      });
    }
  })();
  inFlightOpsCount += ops;
  inFlightSyncPromises.add(task);
  useUdhaarStore.setState({
    pendingSyncCount: countSyncOperations(readOfflineQueue()) + inFlightOpsCount,
  });
  try {
    await task;
  } finally {
    inFlightSyncPromises.delete(task);
    useUdhaarStore.setState({
      pendingSyncCount: currentPendingCount(),
    });
  }
}

export async function flushOfflineQueue(
  externalSignal?: AbortSignal
): Promise<{ remaining: number; lastError: string | null }> {
  if (typeof window === 'undefined') return { remaining: 0, lastError: null };
  const storeSnap = useUdhaarStore.getState();
  const importedIds = detectImportedTxIds(storeSnap.transactions, storeSnap.auditLogs);
  const purgedPartySet = new Set(storeSnap.purgedPartyIds);
  const purgedTxSet = new Set(storeSnap.purgedTxIds);
  const rawQueue = await readAllOfflineQueue();
  const queue = normalizeAndCoalesceQueue(rawQueue, importedIds, purgedPartySet, purgedTxSet);
  if (queue.length !== rawQueue.length || importedIds.size > 0) {
    writeOfflineQueue(queue);
  }

  const totalPending = countSyncOperations(queue);
  if (isBrowserOffline()) {
    useUdhaarStore.setState({ pendingSyncCount: totalPending, syncStatus: 'offline', syncError: null });
    return { remaining: totalPending, lastError: null };
  }
  if (isFlushingQueue) {
    return { remaining: totalPending, lastError: useUdhaarStore.getState().syncError };
  }
  if (!queue.length) {
    clearRetryTimer(true);
    useUdhaarStore.setState({ pendingSyncCount: 0 });
    return { remaining: 0, lastError: null };
  }

  isFlushingQueue = true;
  try {
    let lastError: string | null = null;
    for (let i = 0; i < queue.length; i++) {
      if (externalSignal?.aborted) {
        const rest = queue.slice(i);
        writeOfflineQueue(rest);
        const remCount = countSyncOperations(rest);
        useUdhaarStore.setState({ pendingSyncCount: remCount });
        return { remaining: remCount, lastError: 'Cancelled' };
      }
      const res = await sendSyncItem(queue[i], externalSignal);
      if (!res.ok) {
        lastError = res.error ?? 'Sync failed';
        const rest = queue.slice(i);
        writeOfflineQueue(rest);
        const remCount = countSyncOperations(rest);
        useUdhaarStore.setState({
          pendingSyncCount: remCount,
          syncError: lastError,
        });
        scheduleSyncRetry();
        return { remaining: remCount, lastError };
      }
      const nextRest = queue.slice(i + 1);
      writeOfflineQueue(nextRest);
      useUdhaarStore.setState({
        pendingSyncCount: countSyncOperations(nextRest) + inFlightOpsCount,
        lastSyncAt: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
      });
    }
    writeOfflineQueue([]);
    clearRetryTimer(true);
    useUdhaarStore.setState({
      pendingSyncCount: inFlightOpsCount,
      syncError: null,
    });
    return { remaining: 0, lastError: null };
  } finally {
    isFlushingQueue = false;
  }
}

const yieldToUi = () => new Promise<void>((resolve) => setTimeout(resolve, 16));

function waitForLocalPersistHydration(): Promise<void> {
  if (typeof window === 'undefined' || useUdhaarStore.getState().hasLocalHydrated) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      unsub();
      resolve();
    };
    const timer = setTimeout(done, 500);
    const unsub = useUdhaarStore.subscribe((st) => {
      if (st.hasLocalHydrated) done();
    });
    if (useUdhaarStore.getState().hasLocalHydrated) done();
  });
}

let prevPersistedFields: Record<string, unknown> | null = null;

const smartIdbStorage: PersistStorage<Partial<UdhaarState>> = {
  getItem: async (name: string): Promise<StorageValue<Partial<UdhaarState>> | null> => {
    const raw = await idbPersistStorage.getItem(name);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as StorageValue<Partial<UdhaarState>>;
      if (parsed?.state && typeof parsed.state === 'object') {
        prevPersistedFields = { ...(parsed.state as Record<string, unknown>) };
      }
      return parsed;
    } catch {
      return null;
    }
  },
  setItem: async (name: string, value: StorageValue<Partial<UdhaarState>>): Promise<void> => {
    if (typeof window !== 'undefined' && !useUdhaarStore.getState().hasLocalHydrated) {
      return;
    }
    const nextState = (value?.state ?? {}) as Record<string, unknown>;
    if (prevPersistedFields) {
      let dirty = false;
      for (const k of Object.keys(nextState)) {
        if (!Object.is(prevPersistedFields[k], nextState[k])) {
          dirty = true;
          break;
        }
      }
      if (!dirty) return;
    }
    prevPersistedFields = { ...nextState };
    await idbPersistStorage.setItem(name, JSON.stringify(value));
  },
  removeItem: async (name: string): Promise<void> => {
    prevPersistedFields = null;
    await idbPersistStorage.removeItem(name);
  },
};

export const useUdhaarStore = create<UdhaarState>()(
  persist<UdhaarState, [], [], Partial<UdhaarState>>(
    (set, get) => ({
      books: INITIAL_BOOKS,
      activeBookId: 'book-pgs',
      currentRole: 'owner',
      parties: [],
      transactions: [],
      adjustments: [],
      cashbookEntries: [],
      expenseCategories: DEFAULT_EXPENSE_CATEGORIES,
      auditLogs: [],
      purgedPartyIds: [],
      purgedTxIds: [],
      importedCsvHashes: [],
      csvImportGuardVersion: CSV_IMPORT_GUARD_VERSION,
      hasLocalHydrated: false,
      csvImportProgress: null,
      syncProgress: null,
      lastServerTxUpdatedAt: null,
      isHydrated: false,
      syncStatus: 'connected',
      syncError: null,
      syncJustCompleted: false,
      lastSyncAt: null,
      pendingSyncCount: typeof window !== 'undefined' ? countSyncOperations(readOfflineQueue()) : 0,
      isModalOpen: false,
      autoSendMessage: true,
      autoSendDefaultV5: true,
      messageChannel: 'whatsapp',
      partySortBy: 'recent',

      setModalOpen: (open) => set({ isModalOpen: open }),
      setMessageSettings: ({ autoSendMessage, messageChannel }) => {
        set({ autoSendMessage, messageChannel });
        const activeBook =
          get().books.find((b) => b.id === get().activeBookId) ?? get().books[0];
        if (activeBook) {
          syncToServer('UPDATE_POLICY', {
            bookId: activeBook.id,
            policy: activeBook.defaultPolicy,
            upiId: activeBook.upiId,
            reminderSchedule: activeBook.reminderSchedule ?? DEFAULT_REMINDER_SCHEDULE,
            messageSettings: { autoSendMessage, messageChannel, v: 5 },
          });
        }
      },
      setPartySortBy: (partySortBy) => set({ partySortBy }),

      syncNow: async () => {
        clearRetryTimer(true);
        if (activeHydrateController) {
          activeHydrateController.abort();
          activeHydrateController = null;
        }
        isHydrating = false;
        isFlushingQueue = false;
        lastHydrateSuccessAt = 0;
        await get().hydrateFromServer(true);
      },

      forceBypassFlushAndReload: async () => {
        await waitForLocalPersistHydration();
        if (isBrowserOffline()) {
          return {
            ok: false,
            uploadedParties: 0,
            uploadedTxs: 0,
            error: 'Internet band hai — Direct Sync ke liye online hona zaroori hai.',
          };
        }

        clearRetryTimer(true);
        if (activeHydrateController) {
          activeHydrateController.abort();
          activeHydrateController = null;
        }
        isHydrating = false;
        isFlushingQueue = false;
        lastHydrateSuccessAt = 0;

        set({
          syncStatus: 'syncing',
          syncError: null,
          syncProgress: {
            phase: 'downloading',
            sent: 0,
            total: 0,
            remaining: currentPendingCount(),
            label: 'Direct check: server IDs load ho rahe hain',
          },
        });

        try {
          const controller = new AbortController();
          const abortTimer = setTimeout(() => controller.abort(), 25_000);
          let idsData: Record<string, unknown>;
          try {
            const idsRes = await fetch('/api/sync?idsOnly=1', {
              signal: controller.signal,
              cache: 'no-store',
            });
            if (!idsRes.ok) {
              throw new Error(`Server IDs check failed (HTTP ${idsRes.status})`);
            }
            idsData = await idsRes.json();
          } finally {
            clearTimeout(abortTimer);
          }

          if (!Array.isArray(idsData?.books) || idsData.books.length === 0) {
            throw new Error('Server book record nahi mila');
          }
          const primaryBookId = String((idsData.books[0] as Record<string, unknown>).id);
          const serverPartyIds = new Set<string>(
            ((idsData.parties as Record<string, unknown>[]) ?? []).map((p) => String(p.id))
          );
          const serverPurgedIds = new Set<string>(
            ((idsData.purgedTxIds as unknown[]) ?? []).map(String)
          );
          const serverTxIds = new Set<string>([
            ...((idsData.txIds as unknown[]) ?? []).map(String),
            ...serverPurgedIds,
          ]);

          const purgedPartySet = new Set<string>(get().purgedPartyIds);
          const purgedTxSet = new Set<string>([...get().purgedTxIds, ...serverPurgedIds]);

          // Gather EVERY local item (memory + queue + rescue backup + legacy localStorage)
          const rawQueue = await readAllOfflineQueue();
          const rescueCandidates: string[] = [];
          const idbRescue = await readIdbRaw(LEGACY_RESCUE_KEY);
          if (idbRescue) rescueCandidates.push(idbRescue);
          if (typeof window !== 'undefined') {
            try {
              const lsRaw = window.localStorage.getItem('udhaar_book_storage');
              if (lsRaw) rescueCandidates.push(lsRaw);
            } catch {
              // ignore
            }
          }

          const allParties = [...get().parties];
          const seenParty = new Set(allParties.map((p) => p.id));
          const allTxs = [...get().transactions];
          const seenTx = new Set(allTxs.map((t) => t.id));

          for (const item of rawQueue) {
            const p = (item.payload ?? {}) as Record<string, unknown>;
            if (item.type === 'ADD_PARTY' && p.id && !seenParty.has(String(p.id))) {
              seenParty.add(String(p.id));
              allParties.push(p as unknown as Party);
            } else if (item.type === 'ADD_TRANSACTION' && p.id && !seenTx.has(String(p.id))) {
              seenTx.add(String(p.id));
              allTxs.push(p as unknown as Transaction);
            } else if (item.type === 'BATCH_SYNC') {
              for (const np of (p.parties as Party[]) ?? []) {
                if (np?.id && !seenParty.has(np.id)) {
                  seenParty.add(np.id);
                  allParties.push(np);
                }
              }
              for (const nt of (p.transactions as Transaction[]) ?? []) {
                if (nt?.id && !seenTx.has(nt.id)) {
                  seenTx.add(nt.id);
                  allTxs.push(nt);
                }
              }
            } else if (item.type === 'IMPORT_OLD_ENTRIES') {
              for (const np of (p.newParties as Party[]) ?? []) {
                if (np?.id && !seenParty.has(np.id)) {
                  seenParty.add(np.id);
                  allParties.push(np);
                }
              }
              for (const nt of (p.newTransactions as Transaction[]) ?? []) {
                if (nt?.id && !seenTx.has(nt.id)) {
                  seenTx.add(nt.id);
                  allTxs.push(nt);
                }
              }
            }
          }

          for (const raw of rescueCandidates) {
            try {
              const parsed = JSON.parse(raw) as { state?: Partial<UdhaarState> };
              const st = parsed?.state;
              if (!st) continue;
              for (const pid of st.purgedPartyIds ?? []) purgedPartySet.add(String(pid));
              for (const tid of st.purgedTxIds ?? []) purgedTxSet.add(String(tid));
              for (const p of st.parties ?? []) {
                if (p?.id && !seenParty.has(p.id)) {
                  seenParty.add(p.id);
                  allParties.push(p);
                }
              }
              for (const t of st.transactions ?? []) {
                if (t?.id && !seenTx.has(t.id)) {
                  seenTx.add(t.id);
                  allTxs.push(t);
                }
              }
            } catch {
              // ignore malformed blob
            }
          }

          const missingParties = allParties
            .filter((p) => isUuid(p.id) && !serverPartyIds.has(p.id) && !purgedPartySet.has(p.id))
            .map((p) => ({ ...p, bookId: primaryBookId }));
          const validPartyIds = new Set([...serverPartyIds, ...missingParties.map((p) => p.id)]);
          const missingTxs = allTxs
            .filter(
              (t) =>
                isUuid(t.id) &&
                Number(t.amountPaise) > 0 &&
                !serverTxIds.has(t.id) &&
                !purgedTxSet.has(t.id) &&
                !purgedPartySet.has(t.partyId) &&
                validPartyIds.has(t.partyId)
            )
            .map((t) => ({ ...t, bookId: primaryBookId }));

          const batches: Array<{ item: QueuedSyncItem; count: number }> = [];
          for (let i = 0; i < missingParties.length; i += 200) {
            const slice = missingParties.slice(i, i + 200);
            batches.push({
              item: {
                type: 'BATCH_SYNC',
                payload: { bookId: primaryBookId, parties: slice, transactions: [] },
              },
              count: slice.length,
            });
          }
          for (let i = 0; i < missingTxs.length; i += 300) {
            const slice = missingTxs.slice(i, i + 300);
            batches.push({
              item: {
                type: 'BATCH_SYNC',
                payload: { bookId: primaryBookId, parties: [], transactions: slice },
              },
              count: slice.length,
            });
          }

          const totalUpload = missingParties.length + missingTxs.length;
          let sent = 0;
          for (let i = 0; i < batches.length; i++) {
            const b = batches[i];
            set({
              pendingSyncCount: Math.max(0, totalUpload - sent),
              syncProgress: {
                phase: 'uploading',
                sent,
                total: totalUpload,
                remaining: Math.max(0, totalUpload - sent),
                batchDone: i,
                batchTotal: batches.length,
                label: 'Direct batch upload Supabase par ja raha hai',
              },
            });
            const res = await sendSyncItem(b.item);
            if (!res.ok) {
              throw new Error(res.error ?? `Direct batch ${i + 1} failed`);
            }
            sent += b.count;
          }

          // Clear local cache + stuck queue ONLY after all batches succeeded on server
          writeOfflineQueue([]);
          safeLocalRemove('udhaar_book_storage');
          await Promise.all([
            removeIdbRaw(LEGACY_RESCUE_KEY),
            removeIdbRaw(IDB_QUEUE_KEY),
            removeIdbRaw('udhaar_book_storage'),
          ]);
          prevPersistedFields = null;

          // Clear any old browser caches cleanly while keeping login session untouched
          if (typeof window !== 'undefined' && 'caches' in window) {
            try {
              const keys = await window.caches.keys();
              await Promise.all(keys.map((k) => window.caches.delete(k)));
            } catch {
              // ignore cache cleanup error
            }
          }

          set({
            parties: [],
            transactions: [],
            adjustments: [],
            lastServerTxUpdatedAt: null,
            pendingSyncCount: 0,
            syncProgress: {
              phase: 'downloading',
              sent: 0,
              total: 0,
              remaining: 0,
              label: 'Server se fresh data load ho raha hai',
            },
          });

          await get().hydrateFromServer(true);
          return {
            ok: true,
            uploadedParties: missingParties.length,
            uploadedTxs: missingTxs.length,
          };
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Direct sync fail ho gaya';
          set({
            syncStatus: isBrowserOffline() ? 'offline' : 'error',
            syncError: msg,
            syncProgress: null,
          });
          return {
            ok: false,
            uploadedParties: 0,
            uploadedTxs: 0,
            error: msg,
          };
        }
      },

      hydrateFromServer: async (force = false) => {
        await waitForLocalPersistHydration();
        if (get().csvImportProgress) {
          return;
        }
        if (isHydrating) {
          if (!force && Date.now() - hydrateStartedAt < SYNC_TOTAL_TIMEOUT_MS + 2000) return;
          if (activeHydrateController) {
            activeHydrateController.abort();
            activeHydrateController = null;
          }
          isHydrating = false;
          isFlushingQueue = false;
        }
        if (!force && get().isHydrated && Date.now() - lastHydrateSuccessAt < 60_000) {
          return;
        }

        const rawInitialQueue = await readAllOfflineQueue();
        if (rawInitialQueue.length > 0) {
          const importedIds = detectImportedTxIds(get().transactions, get().auditLogs);
          const purgedPSet = new Set(get().purgedPartyIds);
          const purgedTSet = new Set(get().purgedTxIds);
          const compacted = normalizeAndCoalesceQueue(
            rawInitialQueue,
            importedIds,
            purgedPSet,
            purgedTSet
          );
          if (compacted.length !== rawInitialQueue.length || importedIds.size > 0) {
            writeOfflineQueue(compacted);
          }
        }

        const currentPending = currentPendingCount();
        if (isBrowserOffline()) {
          set({
            syncStatus: 'offline',
            syncError: null,
            syncProgress: null,
            pendingSyncCount: currentPending,
            isHydrated: true,
          });
          return;
        }

        const myEpoch = ++syncEpoch;
        const controller = new AbortController();
        activeHydrateController = controller;
        isHydrating = true;
        hydrateStartedAt = Date.now();
        let timeoutErrorMsg: string | null = null;
        let currentStageLabel = 'Server se connect ho raha hai';
        const syncDeadlineTimer = setTimeout(() => {
          timeoutErrorMsg = `Sync 30 second timeout (${currentStageLabel}) — internet slow hai ya server jawaab nahi de raha. Sync Now dabayein.`;
          controller.abort();
        }, SYNC_TOTAL_TIMEOUT_MS);

        const fetchJsonWithTimeout = async (url: string, init?: RequestInit): Promise<Response> => {
          const reqController = new AbortController();
          const onParentAbort = () => reqController.abort();
          if (controller.signal.aborted) reqController.abort();
          else controller.signal.addEventListener('abort', onParentAbort, { once: true });
          const reqTimer = setTimeout(() => reqController.abort(), SYNC_REQUEST_TIMEOUT_MS);
          try {
            return await fetch(url, { ...init, signal: reqController.signal, cache: 'no-store' });
          } catch (err) {
            if (timeoutErrorMsg) throw new Error(timeoutErrorMsg);
            if (err instanceof Error && err.name === 'AbortError' && !controller.signal.aborted) {
              throw new Error(`Request 15s timeout (${currentStageLabel})`);
            }
            throw err;
          } finally {
            clearTimeout(reqTimer);
            controller.signal.removeEventListener('abort', onParentAbort);
          }
        };

        set({
          syncStatus: 'syncing',
          syncError: null,
          pendingSyncCount: currentPending,
          syncProgress: {
            phase: 'downloading',
            sent: 0,
            total: 0,
            remaining: currentPending,
            label: currentStageLabel,
          },
        });

        try {
          if (inFlightSyncPromises.size > 0) {
            await Promise.race([
              Promise.allSettled(Array.from(inFlightSyncPromises)),
              new Promise<void>((resolve) => setTimeout(resolve, 6000)),
            ]);
          }
          if (myEpoch !== syncEpoch) return;

          // Phase 1: Flush ONLY non-additive mutations (edits/voids/deletes/policy/restore) first;
          // keep additive entries until Phase 3 checks what is already on Supabase (never re-send synced entries).
          const allQueued = await readAllOfflineQueue();
          const mutationQueue = allQueued.filter((item) => !ADDITIVE_QUEUE_TYPES.has(item.type));
          const additiveQueue = allQueued.filter((item) => ADDITIVE_QUEUE_TYPES.has(item.type));

          if (mutationQueue.length > 0) {
            currentStageLabel = 'Edits/updates sync ho rahe hain';
            for (let i = 0; i < mutationQueue.length; i++) {
              if (controller.signal.aborted || myEpoch !== syncEpoch) {
                throw new Error(timeoutErrorMsg ?? 'Sync cancelled');
              }
              set({
                syncProgress: {
                  phase: 'uploading',
                  sent: i,
                  total: mutationQueue.length,
                  remaining: mutationQueue.length - i,
                  label: currentStageLabel,
                },
              });
              const mRes = await sendSyncItem(mutationQueue[i], controller.signal);
              if (!mRes.ok) {
                const unsentMutations = mutationQueue.slice(i);
                writeOfflineQueue(
                  coalesceSyncQueue([...unsentMutations, ...additiveQueue], 200, 300)
                );
                const errText = timeoutErrorMsg ?? mRes.error ?? 'Update sync failed';
                set({
                  isHydrated: true,
                  pendingSyncCount: currentPendingCount(),
                  syncError: errText,
                  syncProgress: null,
                  syncStatus: isBrowserOffline() ? 'offline' : 'error',
                });
                if (!isBrowserOffline()) scheduleSyncRetry();
                return;
              }
            }
            writeOfflineQueue(additiveQueue);
          }

          // Pre-check rescue store so even a device upgrading from localStorage takes fast idsOnly path
          let hadLegacyRescue = false;
          const rescueCandidates: string[] = [];
          const idbRescueRaw = await readIdbRaw(LEGACY_RESCUE_KEY);
          if (idbRescueRaw) {
            hadLegacyRescue = true;
            rescueCandidates.push(idbRescueRaw);
          }
          if (typeof window !== 'undefined') {
            try {
              const lsRaw = window.localStorage.getItem('udhaar_book_storage');
              if (lsRaw) {
                hadLegacyRescue = true;
                rescueCandidates.push(lsRaw);
              }
            } catch {
              // ignore storage read error
            }
          }

          const useIdsOnlyMode =
            get().transactions.length > 0 ||
            additiveQueue.length > 0 ||
            rescueCandidates.length > 0;

          // Phase 2: Fast IDs-only metadata sync (~1.5s, ~400KB) when local/queued data exists,
          // or full paginated download (2000/page, max 2 concurrent) on a brand-new empty device.
          currentStageLabel = 'Server se status check ho raha hai';
          set({
            syncProgress: {
              phase: 'downloading',
              sent: 0,
              total: 0,
              remaining: currentPendingCount(),
              label: currentStageLabel,
            },
          });

          const res = await fetchJsonWithTimeout(
            useIdsOnlyMode ? '/api/sync?idsOnly=1' : '/api/sync?light=1&txLimit=2000'
          );
          if (myEpoch !== syncEpoch) return;
          if (!res.ok) {
            let errMsg = `Sync failed (HTTP ${res.status})`;
            try {
              const j = await res.json();
              if (j?.error) errMsg = String(j.error);
            } catch {
              // ignore
            }
            set({
              syncStatus: isBrowserOffline() ? 'offline' : 'error',
              syncError: errMsg,
              syncProgress: null,
              pendingSyncCount: currentPendingCount(),
              isHydrated: true,
            });
            if (!isBrowserOffline() && !timeoutErrorMsg) scheduleSyncRetry();
            return;
          }
          const data = await res.json();
          if (myEpoch !== syncEpoch) return;
          if (!data.books?.length) {
            set({
              isHydrated: true,
              syncStatus: isBrowserOffline() ? 'offline' : 'connected',
              syncProgress: null,
              pendingSyncCount: currentPendingCount(),
            });
            return;
          }

          let allServerTxs: Record<string, unknown>[] = Array.isArray(data.transactions)
            ? [...(data.transactions as Record<string, unknown>[])]
            : [];
          const serverTxIdList: string[] = Array.isArray(data.txIds)
            ? (data.txIds as unknown[]).map(String)
            : [];
          const serverPurgedTxIdsList: string[] = Array.isArray(data.purgedTxIds)
            ? (data.purgedTxIds as unknown[]).map(String)
            : [];
          const serverMaxUpdatedAt: string | null =
            typeof data.maxTxUpdatedAt === 'string' ? data.maxTxUpdatedAt : null;

          if (!useIdsOnlyMode && data.hasMoreTransactions && typeof data.totalTransactions === 'number') {
            const totalTxs = Number(data.totalTransactions);
            const pageOffsets: number[] = [];
            for (let off = allServerTxs.length; off < totalTxs; off += 2000) {
              pageOffsets.push(off);
            }
            // Fetch 2 pages at a time instead of saturating mobile connections with 5+ parallel fetches
            for (let idx = 0; idx < pageOffsets.length; idx += 2) {
              if (controller.signal.aborted || myEpoch !== syncEpoch) {
                throw new Error(timeoutErrorMsg ?? 'Sync cancelled');
              }
              currentStageLabel = `Server entries load (${allServerTxs.length}/${totalTxs})`;
              set({
                syncProgress: {
                  phase: 'downloading',
                  sent: allServerTxs.length,
                  total: totalTxs,
                  remaining: Math.max(0, totalTxs - allServerTxs.length),
                  label: 'Server entries check ho rahi hain',
                },
              });
              const sliceOffsets = pageOffsets.slice(idx, idx + 2);
              const pairPages = await Promise.all(
                sliceOffsets.map(async (off) => {
                  const r = await fetchJsonWithTimeout(`/api/sync?txOnly=1&txOffset=${off}&txLimit=2000`);
                  if (!r.ok) {
                    throw new Error(`Sync pagination failed (HTTP ${r.status})`);
                  }
                  const pageJson = await r.json();
                  return Array.isArray(pageJson?.transactions)
                    ? (pageJson.transactions as Record<string, unknown>[])
                    : [];
                })
              );
              if (myEpoch !== syncEpoch) return;
              allServerTxs = allServerTxs.concat(...pairPages);
            }
          }
          data.transactions = allServerTxs;

          const primaryBookId = String(data.books[0].id);

          const serverPartyIds = new Set<string>(
            (data.parties ?? []).map((p: Record<string, unknown>) => String(p.id))
          );
          const serverPurgedTxSet = new Set<string>(serverPurgedTxIdsList);
          const serverTxIds = new Set<string>([
            ...(useIdsOnlyMode ? serverTxIdList : allServerTxs.map((t) => String(t.id))),
            ...serverPurgedTxIdsList,
          ]);
          const purgedPartySet = new Set<string>(get().purgedPartyIds);
          const purgedTxSet = new Set<string>([...get().purgedTxIds, ...serverPurgedTxIdsList]);

          let localParties = get().parties;
          let localTransactions = markImportedTransactions(get().transactions, get().auditLogs);

          // Collect entries queued inside additiveQueue (ADD_PARTY / ADD_TRANSACTION / BATCH_SYNC / IMPORT_OLD_ENTRIES)
          const queuedExtraParties: Party[] = [];
          const queuedExtraTxs: Transaction[] = [];
          const queuedRemovedOpeningIds: string[] = [];
          for (const item of additiveQueue) {
            const p = (item.payload ?? {}) as Record<string, unknown>;
            if (item.type === 'ADD_PARTY' && p.id) {
              queuedExtraParties.push(p as unknown as Party);
            } else if (item.type === 'ADD_TRANSACTION' && p.id) {
              queuedExtraTxs.push(p as unknown as Transaction);
            } else if (item.type === 'BATCH_SYNC') {
              if (Array.isArray(p.parties)) queuedExtraParties.push(...(p.parties as Party[]));
              if (Array.isArray(p.transactions)) queuedExtraTxs.push(...(p.transactions as Transaction[]));
              if (Array.isArray(p.removedOpeningTxIds)) {
                queuedRemovedOpeningIds.push(...(p.removedOpeningTxIds as string[]).map(String));
              }
            } else if (item.type === 'IMPORT_OLD_ENTRIES') {
              if (Array.isArray(p.newParties)) queuedExtraParties.push(...(p.newParties as Party[]));
              if (Array.isArray(p.newTransactions)) {
                queuedExtraTxs.push(...(p.newTransactions as Transaction[]));
              }
              if (Array.isArray(p.removedOpeningTxIds)) {
                queuedRemovedOpeningIds.push(...(p.removedOpeningTxIds as string[]).map(String));
              }
            }
          }
          for (const rid of queuedRemovedOpeningIds) purgedTxSet.add(rid);

          if (rescueCandidates.length > 0 || queuedExtraParties.length > 0 || queuedExtraTxs.length > 0) {
            const seenPartyIds = new Set(localParties.map((p) => p.id));
            const seenTxIds = new Set(localTransactions.map((t) => t.id));
            const extraParties: Party[] = [];
            const extraTxs: Transaction[] = [];

            for (const p of queuedExtraParties) {
              if (p?.id && !seenPartyIds.has(p.id)) {
                seenPartyIds.add(p.id);
                extraParties.push(p);
              }
            }
            for (const t of queuedExtraTxs) {
              if (t?.id && !seenTxIds.has(t.id)) {
                seenTxIds.add(t.id);
                extraTxs.push(t);
              }
            }

            for (const raw of rescueCandidates) {
              try {
                const parsed = JSON.parse(raw) as { state?: Partial<UdhaarState> };
                const st = parsed?.state;
                if (!st) continue;
                for (const pid of st.purgedPartyIds ?? []) purgedPartySet.add(String(pid));
                for (const tid of st.purgedTxIds ?? []) purgedTxSet.add(String(tid));
                for (const p of st.parties ?? []) {
                  if (p?.id && !seenPartyIds.has(p.id)) {
                    seenPartyIds.add(p.id);
                    extraParties.push(p);
                  }
                }
                for (const t of st.transactions ?? []) {
                  if (t?.id && !seenTxIds.has(t.id)) {
                    seenTxIds.add(t.id);
                    extraTxs.push(t);
                  }
                }
              } catch {
                // ignore malformed rescue blob
              }
            }
            if (extraParties.length > 0) localParties = [...localParties, ...extraParties];
            if (extraTxs.length > 0) {
              localTransactions = markImportedTransactions(
                [...localTransactions, ...extraTxs],
                get().auditLogs
              );
            }
          }

          const partyIdRemap = new Map<string, string>();
          let reconcileError: string | null = null;

          const remappedLocalParties: Party[] = localParties
            .filter((p) => !purgedPartySet.has(p.id))
            .map((p) => {
              if (!isUuid(p.id)) {
                const newId = makeUuid();
                partyIdRemap.set(p.id, newId);
                return { ...p, id: newId, publicToken: newId, bookId: primaryBookId };
              }
              return p;
            });
          const remappedLocalTxs: Transaction[] = localTransactions
            .filter((t) => !purgedTxSet.has(t.id) && Number(t.amountPaise) > 0)
            .map((t) => {
              const newPartyId = partyIdRemap.get(t.partyId) ?? t.partyId;
              const newId = isUuid(t.id) ? t.id : makeUuid();
              return { ...t, id: newId, partyId: newPartyId, bookId: primaryBookId };
            });
          if (partyIdRemap.size > 0) {
            set({ parties: remappedLocalParties, transactions: remappedLocalTxs });
          }

          // Phase 3: Filter out EVERY party/tx already on server so we NEVER re-send synced data
          const missingPartiesMap = new Map<string, Party>();
          for (const p of remappedLocalParties) {
            if (!serverPartyIds.has(p.id) && !purgedPartySet.has(p.id)) {
              missingPartiesMap.set(p.id, { ...p, bookId: primaryBookId });
            }
          }
          const missingParties = Array.from(missingPartiesMap.values());

          const validReconcilePartyIds = new Set<string>([
            ...serverPartyIds,
            ...missingParties.map((p) => p.id),
          ]);
          const missingTxsMap = new Map<string, Transaction>();
          for (const tx of remappedLocalTxs) {
            if (
              !serverTxIds.has(tx.id) &&
              !purgedTxSet.has(tx.id) &&
              !purgedPartySet.has(tx.partyId) &&
              validReconcilePartyIds.has(tx.partyId)
            ) {
              missingTxsMap.set(tx.id, { ...tx, bookId: primaryBookId });
            }
          }
          const missingTxs = Array.from(missingTxsMap.values());

          // Phase 4: Build clean 200-party / 300-tx batches & drop already-synced queue items immediately
          const uploadBatches: Array<{
            item: QueuedSyncItem;
            parties: Party[];
            txs: Transaction[];
            count: number;
          }> = [];
          for (let i = 0; i < missingParties.length; i += 200) {
            const pSlice = missingParties.slice(i, i + 200);
            uploadBatches.push({
              item: {
                type: 'BATCH_SYNC',
                payload: { bookId: primaryBookId, parties: pSlice, transactions: [] },
              },
              parties: pSlice,
              txs: [],
              count: pSlice.length,
            });
          }
          for (let i = 0; i < missingTxs.length; i += 300) {
            const tSlice = missingTxs.slice(i, i + 300);
            uploadBatches.push({
              item: {
                type: 'BATCH_SYNC',
                payload: { bookId: primaryBookId, parties: [], transactions: tSlice },
              },
              parties: [],
              txs: tSlice,
              count: tSlice.length,
            });
          }

          // Persist ONLY genuinely missing batches in queue (immediately clears already-synced entries!)
          writeOfflineQueue(uploadBatches.map((b) => b.item));

          const uploadedParties: Party[] = [];
          const uploadedTxs: Transaction[] = [];
          const totalToUpload = missingParties.length + missingTxs.length;
          let sentToServerCount = 0;

          if (uploadBatches.length > 0) {
            for (let i = 0; i < uploadBatches.length; i++) {
              if (controller.signal.aborted || myEpoch !== syncEpoch) {
                reconcileError = timeoutErrorMsg ?? 'Sync cancelled';
                break;
              }
              const batch = uploadBatches[i];
              const remainingBefore = Math.max(0, totalToUpload - sentToServerCount);
              currentStageLabel = `Batch ${i + 1}/${uploadBatches.length} upload (${sentToServerCount}/${totalToUpload})`;
              set({
                pendingSyncCount: remainingBefore,
                syncProgress: {
                  phase: 'uploading',
                  sent: sentToServerCount,
                  total: totalToUpload,
                  remaining: remainingBefore,
                  batchDone: i,
                  batchTotal: uploadBatches.length,
                  label: 'Pending entries Supabase par bhej rahe hain',
                },
              });

              const resBatch = await sendSyncItem(batch.item, controller.signal);
              if (!resBatch.ok) {
                reconcileError = timeoutErrorMsg ?? resBatch.error ?? 'Batch sync failed';
                writeOfflineQueue(uploadBatches.slice(i).map((b) => b.item));
                break;
              }
              uploadedParties.push(...batch.parties);
              uploadedTxs.push(...batch.txs);
              sentToServerCount += batch.count;
              const remainingAfter = Math.max(0, totalToUpload - sentToServerCount);
              writeOfflineQueue(uploadBatches.slice(i + 1).map((b) => b.item));
              set({
                pendingSyncCount: remainingAfter,
                syncProgress: {
                  phase: 'uploading',
                  sent: sentToServerCount,
                  total: totalToUpload,
                  remaining: remainingAfter,
                  batchDone: i + 1,
                  batchTotal: uploadBatches.length,
                  label: 'Pending entries Supabase par bhej rahe hain',
                },
              });
            }
          }

          if (reconcileError) {
            set({
              isHydrated: true,
              syncStatus: isBrowserOffline() ? 'offline' : 'error',
              syncError: reconcileError,
              syncProgress: null,
              pendingSyncCount: currentPendingCount(),
            });
            if (!isBrowserOffline() && !timeoutErrorMsg) scheduleSyncRetry();
            return;
          }

          // Only after ALL local & rescue entries are confirmed synced to Supabase, clear rescue backup
          if (hadLegacyRescue) {
            await removeIdbRaw(LEGACY_RESCUE_KEY);
            safeLocalRemove('udhaar_book_storage');
          }
          writeOfflineQueue([]);

          const prevBooksMap = new Map(get().books.map((b) => [b.id, b]));
          let serverMessageSettings:
            | { autoSendMessage?: boolean; messageChannel?: MessageChannel; v?: number }
            | undefined;
          const books: Book[] = data.books.map((b: Record<string, unknown>, idx: number) => {
            const id = String(b.id);
            const prevBook = prevBooksMap.get(id);
            const rawPolicy = ((b.default_policy as Record<string, unknown>) ?? {}) as Record<string, unknown>;
            const { _reminderSchedule, _messageSettings, ...cleanPolicy } = rawPolicy;
            if (
              _messageSettings &&
              typeof _messageSettings === 'object' &&
              (id === get().activeBookId || (idx === 0 && !serverMessageSettings))
            ) {
              serverMessageSettings = _messageSettings as {
                autoSendMessage?: boolean;
                messageChannel?: MessageChannel;
                v?: number;
              };
            }
            const serverSchedule = _reminderSchedule as ReminderSchedule | undefined;
            const mergedSchedule = serverSchedule ?? prevBook?.reminderSchedule ?? DEFAULT_REMINDER_SCHEDULE;
            const normalizedIntervals =
              Array.isArray(mergedSchedule.overdueIntervals) && mergedSchedule.overdueIntervals.length > 0
                ? mergedSchedule.overdueIntervals
                : DEFAULT_REMINDER_SCHEDULE.overdueIntervals;

            return {
              id,
              name: String(b.name),
              shopName: String(b.shop_name),
              upiId: resolveUpiId(typeof b.upi_id === 'string' ? b.upi_id : undefined),
              phone: String(b.phone ?? ''),
              defaultPolicy: Object.keys(cleanPolicy).length
                ? ({ ...DEFAULT_POLICY, ...cleanPolicy } as InterestPolicySnapshot)
                : DEFAULT_POLICY,
              managerWaiverLimitPaise: Number(b.manager_waiver_limit_paise ?? 50000),
              reminderSchedule: {
                beforeDueDays: mergedSchedule.beforeDueDays ?? 3,
                onDueDate: mergedSchedule.onDueDate ?? true,
                overdueIntervals: normalizedIntervals,
                smsFallback: mergedSchedule.smsFallback ?? true,
              },
            };
          });

          const existingPartyMap = new Map(get().parties.map((p) => [p.id, p]));
          const parties: Party[] = (data.parties ?? [])
            .filter((p: Record<string, unknown>) => {
              const id = String(p.id);
              const tags = Array.isArray(p.tags) ? (p.tags as unknown[]) : [];
              return !purgedPartySet.has(id) && !tags.includes('purged_from_ui');
            })
            .map((p: Record<string, unknown>) => {
              const prev = existingPartyMap.get(String(p.id));
              const tagMeta = parsePartyTags(p.tags);
              const rawArchived = Boolean(p.is_archived);
              const isDeleted =
                Boolean(tagMeta.hasDeletedTag) || (rawArchived && !tagMeta.hasArchivedTag);
              const isArchived = rawArchived && !isDeleted;
              return {
                id: String(p.id),
                bookId: String(p.book_id),
                type: p.type as 'customer' | 'supplier',
                name: String(p.name),
                phone: String(p.phone ?? ''),
                address: p.address ? String(p.address) : prev?.address,
                gstin: tagMeta.gstin ?? prev?.gstin,
                dueDate: tagMeta.dueDate ?? prev?.dueDate,
                creditLimitPaise: p.credit_limit_paise ? Number(p.credit_limit_paise) : undefined,
                interestOverride: (p.interest_override as Partial<InterestPolicySnapshot>) ?? null,
                reminderOptOut: Boolean(p.reminder_opt_out),
                messageLanguage: tagMeta.messageLanguage ?? prev?.messageLanguage ?? 'hinglish',
                publicToken: String(p.id),
                promiseDate:
                  tagMeta.promiseDate ??
                  (prev?.promiseDate && isValidPromiseDate(prev.promiseDate)
                    ? prev.promiseDate
                    : undefined),
                isArchived,
                isDeleted,
                createdAt: p.created_at ? String(p.created_at) : prev?.createdAt,
              };
            });

          const activeServerPartyIds = new Set([
            ...parties.map((p) => p.id),
            ...uploadedParties.map((p) => p.id),
          ]);
          const existingTxMap = new Map(get().transactions.map((t) => [t.id, t]));
          const mapServerTxRow = (t: Record<string, unknown>): Transaction => {
            const prev = existingTxMap.get(String(t.id));
            const rawSnap = (t.policy_snapshot as Record<string, unknown>) ?? {};
            const mode = rawSnap._paymentMode as Transaction['paymentMode'] | undefined;
            const voidReason = t.void_reason ? String(t.void_reason) : undefined;
            const isArchivedVoid = Boolean(voidReason?.startsWith('ARCHIVED_VOID::'));
            return {
              id: String(t.id),
              bookId: String(t.book_id),
              partyId: String(t.party_id),
              direction: t.direction as 'gave' | 'got',
              amountPaise: Number(t.amount_paise),
              entryDate: String(t.entry_date),
              dueDate: String(t.due_date ?? t.entry_date),
              interestFreeTill: String(t.interest_free_till ?? t.entry_date),
              policySnapshot: (t.policy_snapshot as InterestPolicySnapshot) ?? DEFAULT_POLICY,
              note: t.note ? String(t.note) : undefined,
              billPhotoUrl: t.bill_photo_path ? String(t.bill_photo_path) : prev?.billPhotoUrl,
              voiceNoteUrl: prev?.voiceNoteUrl,
              paymentMode: mode ?? prev?.paymentMode,
              isOpeningBalance: Boolean(t.is_opening_balance),
              isImported: Boolean(rawSnap._isImported),
              isVoid: Boolean(t.is_void),
              voidReason,
              archivedFromUi: voidReason === 'ARCHIVED_FROM_UI' || isArchivedVoid,
              createdBy: 'Owner',
              createdAt: String(t.created_at),
            };
          };

          let transactions: Transaction[] = [];
          if (useIdsOnlyMode) {
            const txById = new Map<string, Transaction>();
            for (const lt of remappedLocalTxs) {
              if (
                !purgedTxSet.has(lt.id) &&
                !serverPurgedTxSet.has(lt.id) &&
                activeServerPartyIds.has(lt.partyId)
              ) {
                txById.set(lt.id, lt);
              }
            }
            for (const ut of uploadedTxs) {
              txById.set(ut.id, ut);
            }

            const prevServerUpdatedAt = get().lastServerTxUpdatedAt;
            if (prevServerUpdatedAt && serverMaxUpdatedAt && serverMaxUpdatedAt !== prevServerUpdatedAt) {
              currentStageLabel = 'Server badlaav sync ho rahe hain';
              const sinceRes = await fetchJsonWithTimeout(
                `/api/sync?txSince=${encodeURIComponent(prevServerUpdatedAt)}`
              );
              if (sinceRes.ok) {
                const sinceJson = await sinceRes.json();
                for (const row of (sinceJson?.transactions ?? []) as Record<string, unknown>[]) {
                  const rid = String(row.id);
                  const reason = row.void_reason ? String(row.void_reason) : '';
                  if (
                    reason === 'PURGED_FROM_UI' ||
                    purgedTxSet.has(rid) ||
                    !activeServerPartyIds.has(String(row.party_id))
                  ) {
                    txById.delete(rid);
                  } else {
                    txById.set(rid, mapServerTxRow(row));
                  }
                }
              }
            }

            const missingOnLocalIds = serverTxIdList.filter(
              (id) => !txById.has(id) && !purgedTxSet.has(id)
            );
            if (missingOnLocalIds.length > 0 && missingOnLocalIds.length <= 2000) {
              currentStageLabel = `Missing ${missingOnLocalIds.length} entries load ho rahi hain`;
              const byIdsRes = await fetchJsonWithTimeout('/api/sync', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  type: 'FETCH_TX_BY_IDS',
                  payload: { ids: missingOnLocalIds },
                }),
              });
              if (!byIdsRes.ok) {
                throw new Error(`Delta fetch failed (HTTP ${byIdsRes.status})`);
              }
              const byIdsJson = await byIdsRes.json();
              for (const row of (byIdsJson?.transactions ?? []) as Record<string, unknown>[]) {
                const rid = String(row.id);
                const reason = row.void_reason ? String(row.void_reason) : '';
                if (
                  reason !== 'PURGED_FROM_UI' &&
                  !purgedTxSet.has(rid) &&
                  activeServerPartyIds.has(String(row.party_id))
                ) {
                  txById.set(rid, mapServerTxRow(row));
                }
              }
            } else if (missingOnLocalIds.length > 2000) {
              const totalTxs = serverTxIdList.length;
              const pageOffsets: number[] = [];
              for (let off = 0; off < totalTxs; off += 2000) pageOffsets.push(off);
              const fetchedAll: Record<string, unknown>[] = [];
              for (let idx = 0; idx < pageOffsets.length; idx += 2) {
                currentStageLabel = `Server entries load (${fetchedAll.length}/${totalTxs})`;
                set({
                  syncProgress: {
                    phase: 'downloading',
                    sent: fetchedAll.length,
                    total: totalTxs,
                    remaining: Math.max(0, totalTxs - fetchedAll.length),
                    label: 'Server entries load ho rahi hain',
                  },
                });
                const pairPages = await Promise.all(
                  pageOffsets.slice(idx, idx + 2).map(async (off) => {
                    const r = await fetchJsonWithTimeout(`/api/sync?txOnly=1&txOffset=${off}&txLimit=2000`);
                    if (!r.ok) throw new Error(`Sync pagination failed (HTTP ${r.status})`);
                    const pj = await r.json();
                    return Array.isArray(pj?.transactions) ? (pj.transactions as Record<string, unknown>[]) : [];
                  })
                );
                fetchedAll.push(...pairPages.flat());
              }
              txById.clear();
              for (const row of fetchedAll) {
                const rid = String(row.id);
                const reason = row.void_reason ? String(row.void_reason) : '';
                if (
                  !purgedTxSet.has(rid) &&
                  reason !== 'PURGED_FROM_UI' &&
                  activeServerPartyIds.has(String(row.party_id))
                ) {
                  txById.set(rid, mapServerTxRow(row));
                }
              }
            }
            transactions = Array.from(txById.values());
          } else {
            transactions = (data.transactions ?? [])
              .filter((t: Record<string, unknown>) => {
                const id = String(t.id);
                const reason = t.void_reason ? String(t.void_reason) : '';
                return (
                  !purgedTxSet.has(id) &&
                  reason !== 'PURGED_FROM_UI' &&
                  activeServerPartyIds.has(String(t.party_id))
                );
              })
              .map(mapServerTxRow);
          }

          const adjustments: Adjustment[] = (data.adjustments ?? []).map((a: Record<string, unknown>) => ({
            id: String(a.id),
            bookId: String(a.book_id),
            partyId: String(a.party_id),
            transactionId: String(a.transaction_id),
            type: a.type as 'waiver' | 'settlement_discount',
            amountPaise: Number(a.amount_paise),
            date: String(a.created_at).slice(0, 10),
            reason: String(a.reason),
            createdBy: 'Owner',
          }));

          const currentActive = get().activeBookId;
          const nextActiveBookId = books.some((b) => b.id === currentActive)
            ? currentActive
            : books[0].id;

          const finalParties =
            uploadedParties.length > 0
              ? [
                  ...parties,
                  ...uploadedParties.filter((up) => !parties.some((sp) => sp.id === up.id)),
                ]
              : parties;
          const rawFinalTransactions =
            uploadedTxs.length > 0
              ? [
                  ...uploadedTxs.filter((ut) => !transactions.some((st) => st.id === ut.id)),
                  ...transactions,
                ]
              : transactions;
          const finalTransactions = markImportedTransactions(rawFinalTransactions, get().auditLogs);

          lastHydrateSuccessAt = Date.now();
          clearRetryTimer(true);
          set({
            books,
            activeBookId: nextActiveBookId,
            parties: finalParties,
            transactions: finalTransactions,
            adjustments,
            ...(serverMessageSettings && serverMessageSettings.v === 5
              ? {
                  autoSendMessage: Boolean(serverMessageSettings.autoSendMessage),
                  messageChannel:
                    serverMessageSettings.messageChannel === 'sms' ? 'sms' : 'whatsapp',
                }
              : {}),
            isHydrated: true,
            syncStatus: 'connected',
            syncError: null,
            syncProgress: null,
            lastServerTxUpdatedAt: serverMaxUpdatedAt ?? get().lastServerTxUpdatedAt,
            syncJustCompleted: true,
            pendingSyncCount: currentPendingCount(),
            lastSyncAt: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
          });
          setTimeout(() => {
            useUdhaarStore.setState({ syncJustCompleted: false });
          }, 4000);
          // Lazy-load audit logs in background so Home/Settings never wait on audit_logs
          fetch('/api/sync?audit=1')
            .then((r) => (r.ok ? r.json() : null))
            .then((auditData) => {
              if (!auditData?.auditLogs) return;
              const logs: AuditLog[] = auditData.auditLogs.map((l: Record<string, unknown>) => ({
                id: String(l.id),
                bookId: String(l.book_id),
                actorName: String(l.actor_name ?? 'Owner'),
                action: String(l.action),
                entityType: String(l.entity_type),
                entityId: String(l.entity_id ?? ''),
                details: String(l.reason ?? ''),
                createdAt: String(l.created_at),
              }));
              useUdhaarStore.setState((s) => ({
                auditLogs: logs.slice(0, MAX_LOCAL_AUDIT_LOGS),
                transactions: markImportedTransactions(s.transactions, logs),
              }));
            })
            .catch(() => {});
        } catch (err) {
          if (myEpoch !== syncEpoch) return;
          const offline = isBrowserOffline();
          set({
            isHydrated: true,
            pendingSyncCount: currentPendingCount(),
            syncProgress: null,
            syncStatus: offline ? 'offline' : 'error',
            syncError: offline
              ? null
              : timeoutErrorMsg
              ? timeoutErrorMsg
              : err instanceof Error && err.name === 'AbortError'
              ? `Sync timeout (${currentStageLabel}) — Sync Now dabayein ya retry wait karein`
              : err instanceof Error
              ? err.message
              : 'Sync error',
          });
          if (!isBrowserOffline() && !timeoutErrorMsg) {
            scheduleSyncRetry();
          }
        } finally {
          clearTimeout(syncDeadlineTimer);
          if (activeHydrateController === controller) {
            activeHydrateController = null;
            isHydrating = false;
          }
          if (myEpoch === syncEpoch && useUdhaarStore.getState().syncStatus === 'syncing') {
            useUdhaarStore.setState({
              isHydrated: true,
              syncStatus: isBrowserOffline() ? 'offline' : 'error',
              syncError:
                useUdhaarStore.getState().syncError ??
                timeoutErrorMsg ??
                'Sync ruk gaya — Sync Now dabayein.',
              syncProgress: null,
            });
          }
        }
      },

      setActiveBook: (bookId) => set({ activeBookId: bookId }),
      setRole: (currentRole) => set({ currentRole }),

      addBook: (book) => {
        const id = makeUuid();
        const newBook: Book = { ...book, id };
        const audit = {
          id: `log-${Date.now()}`,
          bookId: id,
          actorName: `User (${get().currentRole})`,
          action: 'BOOK_ADDED',
          entityType: 'book',
          entityId: id,
          details: `Created book: ${book.name}`,
          createdAt: new Date().toISOString(),
        };
        set((s) => ({
          books: [...s.books, newBook],
          activeBookId: id,
          auditLogs: [audit, ...s.auditLogs],
        }));
        syncToServer('ADD_BOOK', newBook, audit);
        return id;
      },

      updateBookPolicy: (bookId, policy, upiId) => {
        const currentBook = get().books.find((b) => b.id === bookId);
        const audit = {
          id: `log-${Date.now()}`,
          bookId,
          actorName: `User (${get().currentRole})`,
          action: 'POLICY_UPDATED',
          entityType: 'book',
          entityId: bookId,
          details: `Updated default interest policy: ${policy.ratePercent}% ${policy.ratePeriod}, grace ${policy.graceValue} ${policy.graceUnit}`,
          createdAt: new Date().toISOString(),
        };
        set((s) => ({
          books: s.books.map((b) =>
            b.id === bookId ? { ...b, defaultPolicy: policy, ...(upiId !== undefined ? { upiId } : {}) } : b
          ),
          auditLogs: [audit, ...s.auditLogs],
        }));
        syncToServer(
          'UPDATE_POLICY',
          {
            bookId,
            policy,
            upiId,
            reminderSchedule: currentBook?.reminderSchedule ?? DEFAULT_REMINDER_SCHEDULE,
            messageSettings: {
              autoSendMessage: get().autoSendMessage,
              messageChannel: get().messageChannel,
              v: 5,
            },
          },
          audit
        );
      },

      updateReminderSchedule: (bookId, schedule) => {
        const currentBook = get().books.find((b) => b.id === bookId);
        const normalizedSchedule: ReminderSchedule = {
          ...schedule,
          overdueIntervals:
            schedule.overdueIntervals.length > 0
              ? schedule.overdueIntervals
              : DEFAULT_REMINDER_SCHEDULE.overdueIntervals,
        };
        const audit = {
          id: `log-${Date.now()}`,
          bookId,
          actorName: `User (${get().currentRole})`,
          action: 'REMINDER_SCHEDULE_UPDATED',
          entityType: 'book',
          entityId: bookId,
          details: `Updated reminder schedule: ${normalizedSchedule.overdueIntervals.join('/')} days, SMS fallback: ${normalizedSchedule.smsFallback ? 'ON' : 'OFF'}`,
          createdAt: new Date().toISOString(),
        };
        set((s) => ({
          books: s.books.map((b) =>
            b.id === bookId ? { ...b, reminderSchedule: normalizedSchedule } : b
          ),
          auditLogs: [audit, ...s.auditLogs],
        }));
        if (currentBook) {
          syncToServer(
            'UPDATE_POLICY',
            {
              bookId,
              policy: currentBook.defaultPolicy,
              upiId: currentBook.upiId,
              reminderSchedule: normalizedSchedule,
              messageSettings: {
                autoSendMessage: get().autoSendMessage,
                messageChannel: get().messageChannel,
                v: 5,
              },
            },
            audit
          );
        }
      },

      setPromiseDate: (partyId, promiseDate) =>
        set((s) => {
          const party = s.parties.find((p) => p.id === partyId);
          if (!party) return s;
          const clean = promiseDate.trim();
          if (clean !== '' && !isValidPromiseDate(clean)) return s;
          const audit = {
            id: `log-${Date.now()}`,
            bookId: party.bookId,
            actorName: `User (${s.currentRole})`,
            action: 'PROMISE_DATE_SET',
            entityType: 'party',
            entityId: partyId,
            details: `${party.name} promised payment on ${clean || 'cleared'}`,
            createdAt: new Date().toISOString(),
          };
          syncToServer('SET_PROMISE_DATE', { partyId, bookId: party.bookId, promiseDate: clean }, audit);
          return {
            parties: s.parties.map((p) =>
              p.id === partyId ? { ...p, promiseDate: clean || undefined } : p
            ),
            auditLogs: [audit, ...s.auditLogs],
          };
        }),

      addParty: (partyInput) => {
        const { openingBalancePaise, openingDirection, ...party } = partyInput;
        const id = makeUuid();
        const publicToken = id;
        const nowIso = new Date().toISOString();
        const audit = {
          id: `log-${Date.now()}`,
          bookId: party.bookId,
          actorName: `User (${get().currentRole})`,
          action: 'PARTY_ADDED',
          entityType: 'party',
          entityId: id,
          details: `Added ${party.type}: ${party.name} (${party.phone})`,
          createdAt: nowIso,
        };
        const newParty: Party = {
          ...party,
          id,
          publicToken,
          createdAt: nowIso,
        };
        set((s) => ({
          parties: [...s.parties, newParty],
          auditLogs: [audit, ...s.auditLogs],
        }));
        syncToServer('ADD_PARTY', newParty, audit);

        if (openingBalancePaise && openingBalancePaise > 0) {
          get().addTransaction({
            bookId: party.bookId,
            partyId: id,
            direction: openingDirection ?? 'gave',
            amountPaise: openingBalancePaise,
            entryDate: todayIST(),
            dueDate: party.dueDate,
            note: 'Opening Balance',
            isOpeningBalance: true,
          });
        }
        return id;
      },

      bulkImportParties: (rows) => {
        const state = get();
        const bookId = state.activeBookId;
        let imported = 0;
        for (const r of rows) {
          const cleanPhone = r.phone.replace(/\D/g, '').slice(-10);
          if (!r.name.trim() || cleanPhone.length !== 10) continue;
          state.addParty({
            bookId,
            type: r.type,
            name: r.name.trim(),
            phone: cleanPhone,
            address: r.address?.trim() || undefined,
            gstin: r.gstin?.trim() || undefined,
            reminderOptOut: false,
            openingBalancePaise: r.openingBalancePaise,
            openingDirection: r.openingDirection,
          });
          imported += 1;
        }
        return imported;
      },

      importOldEntriesFromCsv: async (csvText, fileName) => {
        await waitForLocalPersistHydration();
        const state = get();
        if (state.csvImportProgress) {
          return {
            ok: false,
            importedCount: 0,
            matchedPartiesCount: 0,
            newPartiesCount: 0,
            removedOpeningCount: 0,
            skippedDuplicates: 0,
            error: 'Pichhla CSV import abhi background mein chal raha hai — kripya poora hone dein.',
          };
        }

        if (isBrowserOffline()) {
          return {
            ok: false,
            importedCount: 0,
            matchedPartiesCount: 0,
            newPartiesCount: 0,
            removedOpeningCount: 0,
            skippedDuplicates: 0,
            error: 'Internet band hai — CSV import ke liye online hona zaroori hai.',
          };
        }

        const bookId = state.activeBookId;
        const book = state.books.find((b) => b.id === bookId) ?? state.books[0];
        const parseResult = parseOldEntriesCsv(csvText);
        if (parseResult.error) {
          return {
            ok: false,
            importedCount: 0,
            matchedPartiesCount: 0,
            newPartiesCount: 0,
            removedOpeningCount: 0,
            skippedDuplicates: 0,
            error: parseResult.error,
          };
        }

        const plan = planOldEntriesImport({
          parseResult,
          bookId,
          existingParties: state.parties,
          existingTransactions: state.transactions,
          importedCsvHashes: state.importedCsvHashes,
        });

        if (plan.isDuplicateFile || plan.entriesToImport.length === 0) {
          return {
            ok: false,
            importedCount: 0,
            matchedPartiesCount: plan.matchedPartiesCount,
            newPartiesCount: 0,
            removedOpeningCount: 0,
            skippedDuplicates: plan.duplicateEntryCount,
            error: 'Ye file ya iski entries pehle hi import ho chuki hain! Duplicate roka gaya.',
          };
        }

        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();
        const newParties: Party[] = [];
        const newPartyIdByKey = new Map<string, string>();

        for (let i = 0; i < plan.newPartyNames.length; i++) {
          const name = plan.newPartyNames[i];
          const key = normalizePartyNameKey(name);
          const id = makeUuid();
          const newParty: Party = {
            id,
            bookId,
            type: 'customer',
            name,
            phone: '',
            reminderOptOut: false,
            publicToken: id,
            createdAt: new Date(nowMs + i).toISOString(),
          };
          newParties.push(newParty);
          newPartyIdByKey.set(key, id);
        }

        const newTransactions: Transaction[] = plan.entriesToImport.map((entry, idx) => {
          const targetPartyId =
            entry.existingPartyId ?? newPartyIdByKey.get(entry.normalizedCustomerKey)!;
          // Imported historical entries NEVER accrue interest
          const zeroInterestPolicy: InterestPolicySnapshot = {
            ...book.defaultPolicy,
            interestEnabled: false,
            ratePercent: 0,
            _isImported: true,
          };

          return {
            id: makeUuid(),
            bookId,
            partyId: targetPartyId,
            direction: entry.direction,
            amountPaise: entry.amountPaise,
            entryDate: entry.date,
            dueDate: entry.date,
            interestFreeTill: entry.date,
            policySnapshot: zeroInterestPolicy,
            note: entry.note || undefined,
            isOpeningBalance: false,
            isImported: true,
            isVoid: false,
            createdBy: `User (${state.currentRole})`,
            createdAt: new Date(nowMs + plan.newPartyNames.length + idx).toISOString(),
          };
        });

        const removedOpeningIds = plan.openingBalancesToRemove.map((o) => o.id);
        const removedOpeningSet = new Set(removedOpeningIds);

        const audit: AuditLog = {
          id: `log-${nowMs}`,
          bookId,
          actorName: `User (${state.currentRole})`,
          action: 'OLD_ENTRIES_IMPORTED',
          entityType: 'transaction',
          entityId: bookId,
          details: `Imported ${newTransactions.length} old entries (${plan.matchedPartiesCount} matched, ${newParties.length} new parties, ${removedOpeningIds.length} opening balances replaced)${fileName ? ` from ${fileName}` : ''}`,
          createdAt: nowIso,
        };

        // Upload cleanly in background batches (200 parties / 250 txs), and ONLY apply
        // opening-balance removals, audit log, and duplicate file guard after every batch succeeds.
        const uploadChunks: Array<{
          item: QueuedSyncItem;
          parties: Party[];
          txs: Transaction[];
        }> = [];
        for (let i = 0; i < newParties.length; i += 200) {
          const pSlice = newParties.slice(i, i + 200);
          uploadChunks.push({
            item: {
              type: 'IMPORT_OLD_ENTRIES',
              payload: {
                bookId,
                newParties: pSlice,
                removedOpeningTxIds: [],
                newTransactions: [],
              },
            },
            parties: pSlice,
            txs: [],
          });
        }
        for (let i = 0; i < newTransactions.length; i += 250) {
          const tSlice = newTransactions.slice(i, i + 250);
          const isFinal = i + 250 >= newTransactions.length;
          uploadChunks.push({
            item: {
              type: 'IMPORT_OLD_ENTRIES',
              payload: {
                bookId,
                newParties: [],
                removedOpeningTxIds: isFinal ? removedOpeningIds : [],
                newTransactions: tSlice,
              },
              ...(isFinal ? { audit } : {}),
            },
            parties: [],
            txs: tSlice,
          });
        }

        const totalChunks = uploadChunks.length;
        const succeededParties: Party[] = [];
        const succeededTxs: Transaction[] = [];
        let uploadedCount = 0;
        let failedError: string | null = null;

        set({
          csvImportProgress: {
            fileName: fileName || 'CSV',
            doneChunks: 0,
            totalChunks,
            doneEntries: 0,
            totalEntries: newTransactions.length,
            phase: 'uploading',
          },
        });

        try {
          for (let i = 0; i < uploadChunks.length; i++) {
            const chunk = uploadChunks[i];
            let res: { ok: boolean; error?: string } = { ok: false, error: 'Upload fail ho gaya' };
            for (let attempt = 0; attempt < 3; attempt++) {
              res = await sendSyncItem(chunk.item);
              if (res.ok) break;
              if (isBrowserOffline()) break;
              if (attempt < 2) {
                await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
              }
            }
            if (!res.ok) {
              failedError = res.error ?? 'Server batch upload fail ho gaya';
              break;
            }
            succeededParties.push(...chunk.parties);
            succeededTxs.push(...chunk.txs);
            uploadedCount += chunk.txs.length;

            set({
              csvImportProgress: {
                fileName: fileName || 'CSV',
                doneChunks: i + 1,
                totalChunks,
                doneEntries: uploadedCount,
                totalEntries: newTransactions.length,
                phase: i + 1 === totalChunks ? 'applying' : 'uploading',
              },
            });
            await yieldToUi();
          }

          if (failedError) {
            // Never set importedCsvHashes on incomplete/failed import so user can always retry.
            if (succeededParties.length > 0 || succeededTxs.length > 0) {
              set((s) => ({
                parties:
                  succeededParties.length > 0
                    ? [
                        ...s.parties,
                        ...succeededParties.filter((np) => !s.parties.some((ep) => ep.id === np.id)),
                      ]
                    : s.parties,
                transactions:
                  succeededTxs.length > 0
                    ? [
                        ...succeededTxs.filter((nt) => !s.transactions.some((et) => et.id === nt.id)),
                        ...s.transactions,
                      ]
                    : s.transactions,
                csvImportProgress: null,
              }));
            } else {
              set({ csvImportProgress: null });
            }
            return {
              ok: false,
              importedCount: succeededTxs.length,
              matchedPartiesCount: plan.matchedPartiesCount,
              newPartiesCount: succeededParties.length,
              removedOpeningCount: 0,
              skippedDuplicates: plan.duplicateEntryCount,
              error:
                succeededTxs.length > 0
                  ? `Import adhoora raha (${succeededTxs.length}/${newTransactions.length} entries save hui, baaki fail: ${failedError}). Dobara Import dabayein — bachi hui entries save hongi (duplicate guard abhi nahi laga).`
                  : `Import fail ho gaya (${failedError}). Duplicate guard nahi laga — aap dobara try kar sakte hain.`,
            };
          }

          lastHydrateSuccessAt = Date.now();
          set((s) => ({
            parties: [
              ...s.parties,
              ...newParties.filter((np) => !s.parties.some((ep) => ep.id === np.id)),
            ],
            transactions: [
              ...newTransactions,
              ...s.transactions.filter((t) => !removedOpeningSet.has(t.id)),
            ],
            cashbookEntries:
              removedOpeningIds.length > 0
                ? s.cashbookEntries.filter((c) => !c.linkedTxId || !removedOpeningSet.has(c.linkedTxId))
                : s.cashbookEntries,
            purgedTxIds:
              removedOpeningIds.length > 0
                ? Array.from(new Set([...s.purgedTxIds, ...removedOpeningIds]))
                : s.purgedTxIds,
            importedCsvHashes: s.importedCsvHashes.includes(plan.csvHash)
              ? s.importedCsvHashes
              : [...s.importedCsvHashes, plan.csvHash],
            auditLogs: [audit, ...s.auditLogs].slice(0, MAX_LOCAL_AUDIT_LOGS),
            csvImportProgress: null,
            syncStatus: 'connected',
            syncError: null,
            lastSyncAt: new Date().toLocaleTimeString('en-IN', {
              hour: '2-digit',
              minute: '2-digit',
            }),
          }));

          return {
            ok: true,
            importedCount: newTransactions.length,
            matchedPartiesCount: plan.matchedPartiesCount,
            newPartiesCount: newParties.length,
            removedOpeningCount: removedOpeningIds.length,
            skippedDuplicates: plan.duplicateEntryCount,
          };
        } catch (err) {
          set({ csvImportProgress: null });
          return {
            ok: false,
            importedCount: succeededTxs.length,
            matchedPartiesCount: plan.matchedPartiesCount,
            newPartiesCount: succeededParties.length,
            removedOpeningCount: 0,
            skippedDuplicates: plan.duplicateEntryCount,
            error: `Import error: ${err instanceof Error ? err.message : 'Unknown error'}. Duplicate guard nahi laga — aap dobara try kar sakte hain.`,
          };
        }
      },

      restoreFromBackup: async (backup) => {
        const state = get();
        const bookId = state.activeBookId;
        clearRetryTimer(true);
        if (activeHydrateController) {
          activeHydrateController.abort();
          activeHydrateController = null;
        }
        isHydrating = false;
        isFlushingQueue = false;
        writeOfflineQueue([]);

        const partyIdMap = new Map<string, string>();
        const txIdMap = new Map<string, string>();

        const normalizedParties: Party[] = (backup.parties ?? []).map((p) => {
          const oldId = String(p.id || '');
          const nextId = isUuid(oldId) ? oldId : makeUuid();
          if (oldId) partyIdMap.set(oldId, nextId);
          return {
            ...p,
            id: nextId,
            bookId,
            publicToken: nextId,
            promiseDate:
              p.promiseDate && isValidPromiseDate(p.promiseDate) ? p.promiseDate : undefined,
          };
        });

        const validPartyIds = new Set(normalizedParties.map((p) => p.id));
        const normalizedTxsRaw: Transaction[] = (backup.transactions ?? [])
          .map((t) => {
            const oldId = String(t.id || '');
            const nextId = isUuid(oldId) ? oldId : makeUuid();
            if (oldId) txIdMap.set(oldId, nextId);
            const mappedPartyId = partyIdMap.get(String(t.partyId)) ?? String(t.partyId);
            return {
              ...t,
              id: nextId,
              bookId,
              partyId: mappedPartyId,
            };
          })
          .filter((t) => validPartyIds.has(t.partyId));
        const normalizedTxs = markImportedTransactions(normalizedTxsRaw, state.auditLogs);

        const normalizedAdjs: Adjustment[] = (backup.adjustments ?? [])
          .map((a) => ({
            ...a,
            id: isUuid(a.id) ? a.id : makeUuid(),
            bookId,
            partyId: partyIdMap.get(String(a.partyId)) ?? String(a.partyId),
            transactionId: txIdMap.get(String(a.transactionId)) ?? String(a.transactionId ?? ''),
          }))
          .filter((a) => validPartyIds.has(a.partyId));

        const matchedBook =
          Array.isArray(backup.books) && backup.books.length > 0
            ? backup.books.find((b) => b.id === bookId) ?? backup.books[0]
            : undefined;

        const nowIso = new Date().toISOString();
        const audit: AuditLog = {
          id: `log-${Date.now()}`,
          bookId,
          actorName: `User (${state.currentRole})`,
          action: 'BACKUP_RESTORED',
          entityType: 'book',
          entityId: bookId,
          details: `Restored backup (${normalizedParties.length} parties, ${normalizedTxs.length} entries) and overwrote server`,
          createdAt: nowIso,
        };

        lastHydrateSuccessAt = Date.now();
        set((s) => ({
          parties: normalizedParties,
          transactions: normalizedTxs,
          adjustments: normalizedAdjs,
          ...(matchedBook
            ? {
                books: s.books.map((b) =>
                  b.id === bookId
                    ? {
                        ...b,
                        defaultPolicy: matchedBook.defaultPolicy ?? b.defaultPolicy,
                        upiId: resolveUpiId(matchedBook.upiId ?? b.upiId),
                      }
                    : b
                ),
              }
            : {}),
          purgedPartyIds: [],
          purgedTxIds: [],
          importedCsvHashes: [],
          auditLogs: [audit, ...s.auditLogs].slice(0, MAX_LOCAL_AUDIT_LOGS),
          syncStatus: isBrowserOffline() ? 'offline' : 'syncing',
          syncError: null,
          pendingSyncCount: 1,
        }));

        const item: QueuedSyncItem = {
          type: 'RESTORE_BACKUP',
          payload: {
            bookId,
            book: matchedBook,
            parties: normalizedParties,
            transactions: normalizedTxs,
            adjustments: normalizedAdjs,
          },
          audit,
        };

        const res = await sendSyncItem(item);
        if (!res.ok) {
          enqueueSyncItem(item, res.error);
          return { ok: false, error: res.error };
        }

        lastHydrateSuccessAt = Date.now();
        set({
          syncStatus: 'connected',
          syncError: null,
          syncJustCompleted: true,
          pendingSyncCount: 0,
          lastSyncAt: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
        });
        return { ok: true };
      },

      editParty: (partyId, updates) =>
        set((s) => {
          const party = s.parties.find((p) => p.id === partyId);
          if (!party) return s;
          const audit = {
            id: `log-${Date.now()}`,
            bookId: party.bookId,
            actorName: `User (${s.currentRole})`,
            action: 'PARTY_EDITED',
            entityType: 'party',
            entityId: partyId,
            details: `Updated party ${updates.name} (${updates.phone})`,
            createdAt: new Date().toISOString(),
          };
          syncToServer(
            'EDIT_PARTY',
            { partyId, bookId: party.bookId, promiseDate: party.promiseDate, ...updates },
            audit
          );
          return {
            parties: s.parties.map((p) =>
              p.id === partyId ? { ...p, ...updates } : p
            ),
            auditLogs: [audit, ...s.auditLogs],
          };
        }),

      deleteParty: (partyId) =>
        set((s) => {
          const party = s.parties.find((p) => p.id === partyId);
          if (!party) return s;
          const audit = {
            id: `log-${Date.now()}`,
            bookId: party.bookId,
            actorName: `User (${s.currentRole})`,
            action: 'PARTY_DELETED',
            entityType: 'party',
            entityId: partyId,
            details: `Moved party ${party.name} (${party.phone}) to Recycle Bin`,
            createdAt: new Date().toISOString(),
          };
          syncToServer('DELETE_PARTY', { partyId, bookId: party.bookId }, audit);
          const partyTxIds = new Set(
            s.transactions.filter((t) => t.partyId === partyId).map((t) => t.id)
          );
          return {
            parties: s.parties.map((p) =>
              p.id === partyId ? { ...p, isArchived: false, isDeleted: true } : p
            ),
            cashbookEntries: s.cashbookEntries.filter(
              (c) => !c.linkedTxId || !partyTxIds.has(c.linkedTxId)
            ),
            auditLogs: [audit, ...s.auditLogs],
          };
        }),

      archiveParty: (partyId, archived) =>
        set((s) => {
          const party = s.parties.find((p) => p.id === partyId);
          if (!party) return s;
          const audit = {
            id: `log-${Date.now()}`,
            bookId: party.bookId,
            actorName: `User (${s.currentRole})`,
            action: archived ? 'PARTY_ARCHIVED' : 'PARTY_UNARCHIVED',
            entityType: 'party',
            entityId: partyId,
            details: `${archived ? 'Archived' : 'Restored'} party ${party.name}`,
            createdAt: new Date().toISOString(),
          };
          syncToServer('ARCHIVE_PARTY', { partyId, bookId: party.bookId, archived }, audit);
          return {
            parties: s.parties.map((p) =>
              p.id === partyId ? { ...p, isArchived: archived, isDeleted: false } : p
            ),
            auditLogs: [audit, ...s.auditLogs],
          };
        }),

      restoreParty: (partyId) => {
        get().archiveParty(partyId, false);
      },

      purgeParty: (partyId) =>
        set((s) => {
          const party = s.parties.find((p) => p.id === partyId);
          const bookId = party?.bookId ?? s.activeBookId;
          const audit = {
            id: `log-${Date.now()}`,
            bookId,
            actorName: `User (${s.currentRole})`,
            action: 'PARTY_PURGED',
            entityType: 'party',
            entityId: partyId,
            details: `Permanently removed ${party?.name ?? partyId} from app UI`,
            createdAt: new Date().toISOString(),
          };
          syncToServer('PURGE_PARTY', { partyId, bookId }, audit);
          const removedTxIds = new Set(s.transactions.filter((t) => t.partyId === partyId).map((t) => t.id));
          return {
            parties: s.parties.filter((p) => p.id !== partyId),
            transactions: s.transactions.filter((t) => t.partyId !== partyId),
            cashbookEntries: s.cashbookEntries.filter((c) => !c.linkedTxId || !removedTxIds.has(c.linkedTxId)),
            purgedPartyIds: s.purgedPartyIds.includes(partyId)
              ? s.purgedPartyIds
              : [...s.purgedPartyIds, partyId],
            auditLogs: [audit, ...s.auditLogs],
          };
        }),

      logReminder: (bookId, partyId, partyName, channel, kind = 'reminder') =>
        set((s) => {
          const label =
            kind === 'entry'
              ? 'entry message'
              : kind === 'share'
              ? 'UPI payment request'
              : 'payment reminder';
          const audit = {
            id: `log-${Date.now()}`,
            bookId,
            actorName: `User (${s.currentRole})`,
            action: 'MESSAGE_OPENED',
            entityType: 'party',
            entityId: partyId,
            details: `Message khola gaya (${channel.toUpperCase()} ${label}) - ${partyName} (${new Date().toLocaleString('en-IN')})`,
            createdAt: new Date().toISOString(),
          };
          syncToServer('LOG_REMINDER', { bookId, partyId, channel, kind, status: 'opened' }, audit);
          return {
            auditLogs: [audit, ...s.auditLogs],
          };
        }),

      confirmMessageSent: (logId) =>
        set((s) => {
          const target = s.auditLogs.find((l) => l.id === logId);
          if (!target || target.action !== 'MESSAGE_OPENED') return s;
          const updatedDetails = target.details.startsWith('Message khola gaya')
            ? target.details.replace(/^Message khola gaya/, 'Sent') + ' (Confirmed)'
            : `Sent: ${target.details} (Confirmed)`;
          const updated = {
            ...target,
            action: 'MESSAGE_SENT',
            details: updatedDetails,
          };
          syncToServer('LOG_REMINDER', { bookId: target.bookId, partyId: target.entityId, status: 'sent' }, updated);
          return {
            auditLogs: s.auditLogs.map((l) => (l.id === logId ? updated : l)),
          };
        }),

      addTransaction: ({
        bookId,
        partyId,
        direction,
        amountPaise,
        entryDate,
        dueDate,
        note,
        billPhotoUrl,
        voiceNoteUrl,
        paymentMode,
        isOpeningBalance,
      }) => {
        const state = get();
        const book = state.books.find((b) => b.id === bookId) ?? state.books[0];
        const party = state.parties.find((p) => p.id === partyId);
        const resolvedPartyPolicy = resolvePartyPolicy(book.defaultPolicy, party?.interestOverride);
        const effectivePolicy: InterestPolicySnapshot = resolvedPartyPolicy;

        const resolvedDueDate =
          dueDate ||
          computeInterestFreeTill(entryDate, entryDate, {
            graceValue: effectivePolicy.graceValue,
            graceUnit: effectivePolicy.graceUnit,
            graceFrom: 'entry_date',
          });

        const interestFreeTill = computeInterestFreeTill(entryDate, resolvedDueDate, effectivePolicy);

        const newTx: Transaction = {
          id: makeUuid(),
          bookId,
          partyId,
          direction,
          amountPaise,
          entryDate,
          dueDate: resolvedDueDate,
          interestFreeTill,
          policySnapshot: effectivePolicy,
          note,
          billPhotoUrl,
          voiceNoteUrl,
          paymentMode,
          isOpeningBalance,
          isVoid: false,
          createdBy: `User (${state.currentRole})`,
          createdAt: new Date().toISOString(),
        };

        const audit = {
          id: `log-${Date.now()}`,
          bookId,
          actorName: `User (${state.currentRole})`,
          action: direction === 'gave' ? 'ENTRY_GAVE' : 'ENTRY_GOT',
          entityType: 'transaction',
          entityId: newTx.id,
          details: `${direction === 'gave' ? 'Maine Diya' : 'Maine Liya'} ₹${(amountPaise / 100).toFixed(2)} for ${party?.name ?? partyId}`,
          createdAt: new Date().toISOString(),
        };

        const autoCashbookEntry: CashbookEntry | null =
          party?.type === 'customer' &&
          direction === 'got' &&
          paymentMode === 'cash' &&
          !isOpeningBalance
            ? {
                id: makeUuid(),
                bookId,
                date: entryDate,
                kind: 'in',
                amountPaise,
                mode: 'cash',
                note: `Cash received: ${party?.name ?? 'Party'}${note ? ` - ${note}` : ''}`,
                linkedTxId: newTx.id,
                createdAt: new Date().toISOString(),
              }
            : null;

        set((s) => ({
          transactions: [newTx, ...s.transactions],
          cashbookEntries: autoCashbookEntry
            ? [autoCashbookEntry, ...s.cashbookEntries]
            : s.cashbookEntries,
          auditLogs: [audit, ...s.auditLogs],
        }));
        syncToServer('ADD_TRANSACTION', newTx, audit);

        return newTx;
      },

      voidTransaction: (txId, reason) =>
        set((s) => {
          const tx = s.transactions.find((t) => t.id === txId);
          if (!tx) return s;
          const audit = {
            id: `log-${Date.now()}`,
            bookId: tx.bookId,
            actorName: `User (${s.currentRole})`,
            action: 'ENTRY_VOIDED',
            entityType: 'transaction',
            entityId: txId,
            details: `Voided entry ₹${(tx.amountPaise / 100).toFixed(2)}. Reason: ${reason}`,
            createdAt: new Date().toISOString(),
          };
          syncToServer('VOID_TRANSACTION', { txId, bookId: tx.bookId, reason }, audit);
          return {
            transactions: s.transactions.map((t) =>
              t.id === txId ? { ...t, isVoid: true, voidReason: reason } : t
            ),
            cashbookEntries: s.cashbookEntries.filter((c) => c.linkedTxId !== txId),
            auditLogs: [audit, ...s.auditLogs],
          };
        }),

      restoreTransaction: (txId) =>
        set((s) => {
          const tx = s.transactions.find((t) => t.id === txId);
          if (!tx) return s;
          const party = s.parties.find((p) => p.id === tx.partyId);
          const wasDeletedFromUi = Boolean(tx.archivedFromUi);
          if (wasDeletedFromUi) {
            const decodedReason = tx.voidReason?.startsWith('ARCHIVED_VOID::')
              ? tx.voidReason.slice('ARCHIVED_VOID::'.length).trim() || undefined
              : undefined;
            const audit = {
              id: `log-${Date.now()}`,
              bookId: tx.bookId,
              actorName: `User (${s.currentRole})`,
              action: 'ENTRY_RESTORED',
              entityType: 'transaction',
              entityId: txId,
              details: `Restored voided entry ₹${(tx.amountPaise / 100).toFixed(2)} (remains void)`,
              createdAt: new Date().toISOString(),
            };
            syncToServer(
              'RESTORE_TRANSACTION',
              { txId, bookId: tx.bookId, isVoid: true, voidReason: decodedReason ?? null },
              audit
            );
            return {
              transactions: s.transactions.map((t) =>
                t.id === txId
                  ? { ...t, isVoid: true, voidReason: decodedReason, archivedFromUi: false }
                  : t
              ),
              auditLogs: [audit, ...s.auditLogs],
            };
          }

          const audit = {
            id: `log-${Date.now()}`,
            bookId: tx.bookId,
            actorName: `User (${s.currentRole})`,
            action: 'ENTRY_RESTORED',
            entityType: 'transaction',
            entityId: txId,
            details: `Restored entry ₹${(tx.amountPaise / 100).toFixed(2)}`,
            createdAt: new Date().toISOString(),
          };
          syncToServer(
            'RESTORE_TRANSACTION',
            { txId, bookId: tx.bookId, isVoid: false, voidReason: null },
            audit
          );
          const shouldRestoreCashbook =
            party?.type === 'customer' &&
            tx.direction === 'got' &&
            tx.paymentMode === 'cash' &&
            !tx.isOpeningBalance &&
            !s.cashbookEntries.some((c) => c.linkedTxId === txId);
          const restoredCb: CashbookEntry | null = shouldRestoreCashbook
            ? {
                id: makeUuid(),
                bookId: tx.bookId,
                date: tx.entryDate,
                kind: 'in',
                amountPaise: tx.amountPaise,
                mode: 'cash',
                note: `Cash received: ${party?.name ?? 'Party'}${tx.note ? ` - ${tx.note}` : ''}`,
                linkedTxId: tx.id,
                createdAt: new Date().toISOString(),
              }
            : null;
          return {
            transactions: s.transactions.map((t) =>
              t.id === txId ? { ...t, isVoid: false, voidReason: undefined, archivedFromUi: false } : t
            ),
            cashbookEntries: restoredCb ? [restoredCb, ...s.cashbookEntries] : s.cashbookEntries,
            auditLogs: [audit, ...s.auditLogs],
          };
        }),

      permanentDeleteTransaction: (txId) =>
        set((s) => {
          const tx = s.transactions.find((t) => t.id === txId);
          if (!tx) return s;
          const originalReason = tx.voidReason?.startsWith('ARCHIVED_VOID::')
            ? tx.voidReason.slice('ARCHIVED_VOID::'.length)
            : tx.voidReason && tx.voidReason !== 'ARCHIVED_FROM_UI'
            ? tx.voidReason
            : '';
          const encodedReason = `ARCHIVED_VOID::${originalReason}`;
          const audit = {
            id: `log-${Date.now()}`,
            bookId: tx.bookId,
            actorName: `User (${s.currentRole})`,
            action: 'ENTRY_PERMANENT_DELETED',
            entityType: 'transaction',
            entityId: txId,
            details: `Moved entry ₹${(tx.amountPaise / 100).toFixed(2)} to Recycle Bin`,
            createdAt: new Date().toISOString(),
          };
          syncToServer(
            'PERMANENT_DELETE_TRANSACTION',
            { txId, bookId: tx.bookId, voidReason: encodedReason },
            audit
          );
          return {
            transactions: s.transactions.map((t) =>
              t.id === txId ? { ...t, isVoid: true, archivedFromUi: true, voidReason: encodedReason } : t
            ),
            cashbookEntries: s.cashbookEntries.filter((c) => c.linkedTxId !== txId),
            auditLogs: [audit, ...s.auditLogs],
          };
        }),

      purgeTransaction: (txId) =>
        set((s) => {
          const tx = s.transactions.find((t) => t.id === txId);
          const bookId = tx?.bookId ?? s.activeBookId;
          const audit = {
            id: `log-${Date.now()}`,
            bookId,
            actorName: `User (${s.currentRole})`,
            action: 'ENTRY_PURGED',
            entityType: 'transaction',
            entityId: txId,
            details: `Permanently removed entry ${tx ? `₹${(tx.amountPaise / 100).toFixed(2)}` : txId} from app UI`,
            createdAt: new Date().toISOString(),
          };
          syncToServer('PURGE_TRANSACTION', { txId, bookId }, audit);
          return {
            transactions: s.transactions.filter((t) => t.id !== txId),
            cashbookEntries: s.cashbookEntries.filter((c) => c.linkedTxId !== txId),
            purgedTxIds: s.purgedTxIds.includes(txId)
              ? s.purgedTxIds
              : [...s.purgedTxIds, txId],
            auditLogs: [audit, ...s.auditLogs],
          };
        }),

      editTransaction: (txId, updates) =>
        set((s) => {
          const tx = s.transactions.find((t) => t.id === txId);
          if (!tx) return s;
          const party = s.parties.find((p) => p.id === tx.partyId);
          const audit = {
            id: `log-${Date.now()}`,
            bookId: tx.bookId,
            actorName: `User (${s.currentRole})`,
            action: 'ENTRY_EDITED',
            entityType: 'transaction',
            entityId: txId,
            details: `Edited entry from ₹${(tx.amountPaise / 100).toFixed(2)} (${tx.entryDate}) to ₹${(updates.amountPaise / 100).toFixed(2)} (${updates.entryDate})`,
            createdAt: new Date().toISOString(),
          };
          syncToServer('EDIT_TRANSACTION', { txId, bookId: tx.bookId, ...updates }, audit);
          return {
            transactions: s.transactions.map((t) =>
              t.id === txId
                ? {
                    ...t,
                    amountPaise: updates.amountPaise,
                    entryDate: updates.entryDate,
                    note: updates.note,
                    ...(updates.billPhotoUrl !== undefined ? { billPhotoUrl: updates.billPhotoUrl } : {}),
                  }
                : t
            ),
            cashbookEntries: s.cashbookEntries.map((c) =>
              c.linkedTxId === txId
                ? {
                    ...c,
                    amountPaise: updates.amountPaise,
                    date: updates.entryDate,
                    note: `Cash received: ${party?.name ?? 'Party'}${updates.note ? ` - ${updates.note}` : ''}`,
                  }
                : c
            ),
            auditLogs: [audit, ...s.auditLogs],
          };
        }),

      addWaiver: (adj) => {
        const id = makeUuid();
        const audit = {
          id: `log-${Date.now()}`,
          bookId: adj.bookId,
          actorName: adj.createdBy,
          action: adj.type === 'waiver' ? 'INTEREST_WAIVED' : 'SETTLEMENT_DISCOUNT',
          entityType: 'adjustment',
          entityId: adj.transactionId,
          details: `${adj.type}: ₹${(adj.amountPaise / 100).toFixed(2)}. Reason: ${adj.reason}`,
          createdAt: new Date().toISOString(),
        };
        set((s) => ({
          adjustments: [{ ...adj, id }, ...s.adjustments],
          auditLogs: [audit, ...s.auditLogs],
        }));
        syncToServer('ADD_WAIVER', { ...adj, id }, audit);
      },

      addCashbookEntry: (entry) =>
        set((s) => ({
          cashbookEntries: [
            {
              ...entry,
              id: makeUuid(),
              createdAt: new Date().toISOString(),
            },
            ...s.cashbookEntries,
          ],
        })),

      deleteCashbookEntry: (id) =>
        set((s) => {
          const target = s.cashbookEntries.find((c) => c.id === id);
          if (!target) return s;
          const audit = {
            id: `log-${Date.now()}`,
            bookId: target.bookId,
            actorName: `User (${s.currentRole})`,
            action: 'CASHBOOK_ENTRY_DELETED',
            entityType: 'cashbook',
            entityId: id,
            details: `Deleted Cashbook ${target.kind.toUpperCase()} (${target.mode.toUpperCase()}) ₹${(target.amountPaise / 100).toFixed(2)} (${target.date})${target.category ? ` [${target.category}]` : ''}${target.note ? ` - ${target.note}` : ''}`,
            createdAt: new Date().toISOString(),
          };
          syncToServer('CASHBOOK_ENTRY_DELETED', { id, bookId: target.bookId }, audit);
          return {
            cashbookEntries: s.cashbookEntries.filter((c) => c.id !== id),
            auditLogs: [audit, ...s.auditLogs],
          };
        }),

      addExpenseCategory: (category) =>
        set((s) => {
          const clean = category.trim();
          if (!clean || s.expenseCategories.includes(clean)) return s;
          return { expenseCategories: [...s.expenseCategories, clean] };
        }),

      getPartyBalance: (partyId, asOfDate = todayIST()) => {
        const state = get();
        const party = state.parties.find((p) => p.id === partyId);
        if (!party) {
          return {
            principalPaise: 0,
            interestPaise: 0,
            totalDuePaise: 0,
            isOverdue: false,
            nextDueDate: null,
            isOverLimit: false,
          };
        }
        const book = state.books.find((b) => b.id === party.bookId) ?? state.books[0];
        const activeTxs = state.transactions.filter(
          (t) => t.partyId === partyId && !t.isVoid && !t.archivedFromUi
        );
        const partyAdjustments = state.adjustments.filter((a) => a.partyId === partyId);
        return computePartyBalanceFromData(
          party,
          book.defaultPolicy,
          activeTxs,
          partyAdjustments,
          asOfDate
        );
      },
    }),
    {
      name: 'udhaar_book_storage',
      storage: smartIdbStorage,
      onRehydrateStorage: () => (rehydratedState) => {
        if (rehydratedState) {
          rehydratedState.hasLocalHydrated = true;
        }
        queueMicrotask(() => {
          useUdhaarStore.setState({ hasLocalHydrated: true });
        });
      },
      partialize: (state) => ({
        books: state.books,
        activeBookId: state.activeBookId,
        parties: state.parties,
        transactions: state.transactions,
        adjustments: state.adjustments,
        cashbookEntries: state.cashbookEntries,
        expenseCategories: state.expenseCategories,
        auditLogs: state.auditLogs.slice(0, MAX_LOCAL_AUDIT_LOGS),
        purgedPartyIds: state.purgedPartyIds,
        purgedTxIds: state.purgedTxIds,
        importedCsvHashes: state.importedCsvHashes,
        csvImportGuardVersion: CSV_IMPORT_GUARD_VERSION,
        lastServerTxUpdatedAt: state.lastServerTxUpdatedAt,
        autoSendMessage: state.autoSendMessage,
        autoSendDefaultV5: true,
        messageChannel: state.messageChannel,
        partySortBy: state.partySortBy,
      }),
      merge: (persistedState, currentState) => {
        const persisted = (persistedState as Partial<UdhaarState> | undefined) ?? {};
        const mergedBooks =
          Array.isArray(persisted.books) && persisted.books.length > 0
            ? persisted.books.map((b) => ({
                ...b,
                upiId: resolveUpiId(b.upiId),
                reminderSchedule: b.reminderSchedule?.overdueIntervals?.length
                  ? b.reminderSchedule
                  : DEFAULT_REMINDER_SCHEDULE,
              }))
            : currentState.books;
        const mergedActiveBookId = mergedBooks.some((b) => b.id === persisted.activeBookId)
          ? persisted.activeBookId!
          : mergedBooks[0].id;
        const sanitizedParties = Array.isArray(persisted.parties)
          ? persisted.parties.map((p) => ({
              ...p,
              promiseDate:
                p.promiseDate && isValidPromiseDate(p.promiseDate) ? p.promiseDate : undefined,
            }))
          : currentState.parties;
        const persistedAuditLogs = Array.isArray(persisted.auditLogs)
          ? persisted.auditLogs.slice(0, MAX_LOCAL_AUDIT_LOGS)
          : currentState.auditLogs;
        const persistedTxs = Array.isArray(persisted.transactions)
          ? markImportedTransactions(persisted.transactions, persistedAuditLogs)
          : currentState.transactions;
        const persistedPurgedParties = new Set(
          Array.isArray(persisted.purgedPartyIds) ? persisted.purgedPartyIds : []
        );
        const persistedPurgedTxs = new Set(
          Array.isArray(persisted.purgedTxIds) ? persisted.purgedTxIds : []
        );
        // Clear stale pre-v2 optimistic file hashes (e.g. entries-16.csv blocked after failed/crashed import);
        // already-imported files stay protected via row-level existingTxCount matching against saved transactions.
        const isV2Guard = persisted.csvImportGuardVersion === CSV_IMPORT_GUARD_VERSION;
        const migratedCsvHashes =
          isV2Guard && Array.isArray(persisted.importedCsvHashes)
            ? persisted.importedCsvHashes
            : [];
        const coalescedInitQueue =
          typeof window !== 'undefined'
            ? normalizeAndCoalesceQueue(
                readOfflineQueue(),
                detectImportedTxIds(persistedTxs, persistedAuditLogs),
                persistedPurgedParties,
                persistedPurgedTxs
              )
            : [];
        const initialQueueCount =
          typeof window !== 'undefined' ? countSyncOperations(coalescedInitQueue) : 0;
        return {
          ...currentState,
          ...persisted,
          books: mergedBooks,
          parties: sanitizedParties,
          transactions: persistedTxs,
          auditLogs: persistedAuditLogs,
          activeBookId: mergedActiveBookId,
          importedCsvHashes: migratedCsvHashes,
          csvImportGuardVersion: CSV_IMPORT_GUARD_VERSION,
          hasLocalHydrated: true,
          csvImportProgress: null,
          syncProgress: null,
          autoSendMessage: persisted.autoSendDefaultV5
            ? Boolean(persisted.autoSendMessage)
            : true,
          messageChannel: persisted.autoSendDefaultV5
            ? persisted.messageChannel === 'sms'
              ? 'sms'
              : 'whatsapp'
            : 'whatsapp',
          autoSendDefaultV5: true,
          pendingSyncCount: initialQueueCount,
        };
      },
    }
  )
);
