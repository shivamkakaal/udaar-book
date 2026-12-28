import { create } from 'zustand';
import { persist } from 'zustand/middleware';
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
  tx: Pick<Transaction, 'isOpeningBalance' | 'policySnapshot'>,
  bookPolicy: InterestPolicySnapshot,
  partyOverride?: Partial<InterestPolicySnapshot> | null
): InterestPolicySnapshot {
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
  ) => {
    ok: boolean;
    importedCount: number;
    matchedPartiesCount: number;
    newPartiesCount: number;
    removedOpeningCount: number;
    skippedDuplicates: number;
    error?: string;
  };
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

type QueuedSyncItem = { type: string; payload: unknown; audit?: unknown };

let isFlushingQueue = false;
let isHydrating = false;
let lastHydrateSuccessAt = 0;
const inFlightSyncPromises = new Set<Promise<void>>();

export function readOfflineQueue(): QueuedSyncItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeOfflineQueue(queue: QueuedSyncItem[]) {
  if (typeof window === 'undefined') return;
  try {
    if (queue.length === 0) {
      localStorage.removeItem(OFFLINE_QUEUE_KEY);
    } else {
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
    }
  } catch {
    // Ignore storage quota errors
  }
}

function enqueueSyncItem(item: QueuedSyncItem, reason?: string) {
  const existing = readOfflineQueue();
  existing.push(item);
  writeOfflineQueue(existing);
  const offline = typeof navigator !== 'undefined' && !navigator.onLine;
  useUdhaarStore.setState({
    pendingSyncCount: existing.length + inFlightSyncPromises.size,
    syncStatus: offline ? 'offline' : reason ? 'error' : 'connected',
    syncError: offline ? null : reason ?? null,
    syncJustCompleted: false,
  });
}

async function sendSyncItem(item: QueuedSyncItem): Promise<{ ok: boolean; error?: string }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { ok: false, error: 'Internet band hai (Offline)' };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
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
      error: err instanceof Error ? err.message : 'Network error',
    };
  } finally {
    clearTimeout(timer);
  }
}

async function syncToServer(type: string, payload: unknown, audit?: unknown) {
  const task = (async () => {
    const item: QueuedSyncItem = { type, payload, audit };
    const result = await sendSyncItem(item);
    if (!result.ok) {
      enqueueSyncItem(item, result.error);
    } else {
      useUdhaarStore.setState({
        syncStatus: 'connected',
        syncError: null,
        lastSyncAt: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
        pendingSyncCount: readOfflineQueue().length + Math.max(0, inFlightSyncPromises.size - 1),
      });
    }
  })();
  inFlightSyncPromises.add(task);
  useUdhaarStore.setState({
    pendingSyncCount: readOfflineQueue().length + inFlightSyncPromises.size,
  });
  try {
    await task;
  } finally {
    inFlightSyncPromises.delete(task);
    useUdhaarStore.setState({
      pendingSyncCount: readOfflineQueue().length + inFlightSyncPromises.size,
    });
  }
}

export async function flushOfflineQueue(): Promise<{ remaining: number; lastError: string | null }> {
  if (typeof window === 'undefined') return { remaining: 0, lastError: null };
  if (!navigator.onLine) {
    const count = readOfflineQueue().length;
    useUdhaarStore.setState({ pendingSyncCount: count, syncStatus: 'offline', syncError: null });
    return { remaining: count, lastError: null };
  }
  if (isFlushingQueue) {
    return { remaining: readOfflineQueue().length, lastError: useUdhaarStore.getState().syncError };
  }
  const queue = readOfflineQueue();
  if (!queue.length) {
    useUdhaarStore.setState({ pendingSyncCount: 0 });
    return { remaining: 0, lastError: null };
  }

  isFlushingQueue = true;
  try {
    const remaining: QueuedSyncItem[] = [];
    let failed = false;
    let lastError: string | null = null;
    for (const item of queue) {
      if (failed) {
        remaining.push(item);
        continue;
      }
      const res = await sendSyncItem(item);
      if (!res.ok) {
        failed = true;
        lastError = res.error ?? 'Sync failed';
        remaining.push(item);
      }
    }
    writeOfflineQueue(remaining);
    useUdhaarStore.setState({
      pendingSyncCount: remaining.length,
      syncError: lastError,
    });
    return { remaining: remaining.length, lastError };
  } finally {
    isFlushingQueue = false;
  }
}

export const useUdhaarStore = create<UdhaarState>()(
  persist(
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
      isHydrated: false,
      syncStatus: 'connected',
      syncError: null,
      syncJustCompleted: false,
      lastSyncAt: null,
      pendingSyncCount: typeof window !== 'undefined' ? readOfflineQueue().length : 0,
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
        await get().hydrateFromServer(true);
      },

      hydrateFromServer: async (force = false) => {
        if (isHydrating) return;
        if (!force && get().isHydrated && Date.now() - lastHydrateSuccessAt < 60_000) {
          return;
        }
        const currentPending = readOfflineQueue().length;
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          set({
            syncStatus: 'offline',
            syncError: null,
            pendingSyncCount: currentPending,
            isHydrated: true,
          });
          return;
        }

        isHydrating = true;
        set({ syncStatus: 'syncing', syncError: null, pendingSyncCount: currentPending });
        try {
          // Wait for any in-flight mutations (e.g. deleteParty / addTransaction) before pulling server state
          if (inFlightSyncPromises.size > 0) {
            await Promise.allSettled(Array.from(inFlightSyncPromises));
          }
          const flushRes = await flushOfflineQueue();
          if (flushRes.remaining > 0) {
            set({
              isHydrated: true,
              pendingSyncCount: flushRes.remaining,
              syncError: flushRes.lastError,
              syncStatus:
                typeof navigator !== 'undefined' && !navigator.onLine
                  ? 'offline'
                  : flushRes.lastError
                  ? 'error'
                  : 'connected',
            });
            return;
          }

          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 8000);
          let res: Response;
          try {
            res = await fetch('/api/sync?light=1', { signal: controller.signal, cache: 'no-store' });
          } finally {
            clearTimeout(timer);
          }
          if (!res.ok) {
            let errMsg = `Sync failed (HTTP ${res.status})`;
            try {
              const j = await res.json();
              if (j?.error) errMsg = String(j.error);
            } catch {
              // ignore
            }
            set({
              syncStatus:
                typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error',
              syncError: errMsg,
              pendingSyncCount: readOfflineQueue().length,
              isHydrated: true,
            });
            return;
          }
          const data = await res.json();
          if (!data.books?.length) {
            set({
              isHydrated: true,
              syncStatus:
                typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'connected',
              pendingSyncCount: readOfflineQueue().length,
            });
            return;
          }

          const primaryBookId = String(data.books[0].id);

          // Reconcile any local parties/transactions that were created offline on this device
          // (including pre-existing pending items in localStorage) and are not yet on Supabase
          const serverPartyIds = new Set<string>(
            (data.parties ?? []).map((p: Record<string, unknown>) => String(p.id))
          );
          const serverTxIds = new Set<string>(
            (data.transactions ?? []).map((t: Record<string, unknown>) => String(t.id))
          );
          const purgedPartySet = new Set<string>(get().purgedPartyIds);
          const purgedTxSet = new Set<string>(get().purgedTxIds);

          const localParties = get().parties;
          const localTransactions = get().transactions;
          const partyIdRemap = new Map<string, string>();
          let reconcileError: string | null = null;

          // Normalize & upload any unsynced local parties (excluding purged ones)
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
            .filter((t) => !purgedTxSet.has(t.id))
            .map((t) => {
              const newPartyId = partyIdRemap.get(t.partyId) ?? t.partyId;
              const newId = isUuid(t.id) ? t.id : makeUuid();
              return { ...t, id: newId, partyId: newPartyId, bookId: primaryBookId };
            });
          if (partyIdRemap.size > 0) {
            set({ parties: remappedLocalParties, transactions: remappedLocalTxs });
          }

          const uploadedParties: Party[] = [];
          const missingParties = remappedLocalParties.filter(
            (p) => !serverPartyIds.has(p.id) && !purgedPartySet.has(p.id)
          );
          if (missingParties.length > 0) {
            const results = await Promise.all(
              missingParties.map(async (p) => ({
                p,
                result: await sendSyncItem({
                  type: 'ADD_PARTY',
                  payload: { ...p, bookId: primaryBookId },
                }),
              }))
            );
            for (const { p, result } of results) {
              if (!result.ok) {
                reconcileError = result.error ?? 'Party sync failed';
                enqueueSyncItem({ type: 'ADD_PARTY', payload: { ...p, bookId: primaryBookId } }, reconcileError);
              } else {
                uploadedParties.push({ ...p, bookId: primaryBookId });
              }
            }
          }

          const uploadedTxs: Transaction[] = [];
          const missingTxs = remappedLocalTxs.filter(
            (tx) => !serverTxIds.has(tx.id) && !purgedTxSet.has(tx.id) && !purgedPartySet.has(tx.partyId)
          );
          if (missingTxs.length > 0 && !reconcileError) {
            const results = await Promise.all(
              missingTxs.map(async (tx) => ({
                tx,
                result: await sendSyncItem({
                  type: 'ADD_TRANSACTION',
                  payload: { ...tx, bookId: primaryBookId },
                }),
              }))
            );
            for (const { tx, result } of results) {
              if (!result.ok) {
                reconcileError = result.error ?? 'Entry sync failed';
                enqueueSyncItem({ type: 'ADD_TRANSACTION', payload: { ...tx, bookId: primaryBookId } }, reconcileError);
              } else {
                uploadedTxs.push({ ...tx, bookId: primaryBookId });
              }
            }
          }

          if (reconcileError) {
            set({
              isHydrated: true,
              syncStatus: 'error',
              syncError: reconcileError,
              pendingSyncCount: readOfflineQueue().length,
            });
            return;
          }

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

          const activeServerPartyIds = new Set(parties.map((p) => p.id));
          const existingTxMap = new Map(get().transactions.map((t) => [t.id, t]));
          const transactions: Transaction[] = (data.transactions ?? [])
            .filter((t: Record<string, unknown>) => {
              const id = String(t.id);
              const reason = t.void_reason ? String(t.void_reason) : '';
              return (
                !purgedTxSet.has(id) &&
                reason !== 'PURGED_FROM_UI' &&
                activeServerPartyIds.has(String(t.party_id))
              );
            })
            .map((t: Record<string, unknown>) => {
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
                isVoid: Boolean(t.is_void),
                voidReason,
                archivedFromUi: voidReason === 'ARCHIVED_FROM_UI' || isArchivedVoid,
                createdBy: 'Owner',
                createdAt: String(t.created_at),
              };
            });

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
          const finalTransactions =
            uploadedTxs.length > 0
              ? [
                  ...uploadedTxs.filter((ut) => !transactions.some((st) => st.id === ut.id)),
                  ...transactions,
                ]
              : transactions;

          lastHydrateSuccessAt = Date.now();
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
            syncJustCompleted: true,
            pendingSyncCount: readOfflineQueue().length,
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
              useUdhaarStore.setState({ auditLogs: logs });
            })
            .catch(() => {});
        } catch (err) {
          set({
            isHydrated: true,
            pendingSyncCount: readOfflineQueue().length,
            syncStatus:
              typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error',
            syncError:
              typeof navigator !== 'undefined' && !navigator.onLine
                ? null
                : err instanceof Error
                ? err.message
                : 'Sync error',
          });
        } finally {
          isHydrating = false;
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

      importOldEntriesFromCsv: (csvText, fileName) => {
        const state = get();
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
        const partyById = new Map<string, Party>();
        for (const p of state.parties) {
          partyById.set(p.id, p);
        }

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
          partyById.set(id, newParty);
        }

        const newTransactions: Transaction[] = plan.entriesToImport.map((entry, idx) => {
          const targetPartyId =
            entry.existingPartyId ?? newPartyIdByKey.get(entry.normalizedCustomerKey)!;
          const targetParty = partyById.get(targetPartyId);
          const effectivePolicy = resolvePartyPolicy(
            book.defaultPolicy,
            targetParty?.interestOverride
          );
          const resolvedDueDate = computeInterestFreeTill(entry.date, entry.date, {
            graceValue: effectivePolicy.graceValue,
            graceUnit: effectivePolicy.graceUnit,
            graceFrom: 'entry_date',
          });
          const interestFreeTill = computeInterestFreeTill(
            entry.date,
            resolvedDueDate,
            effectivePolicy
          );

          return {
            id: makeUuid(),
            bookId,
            partyId: targetPartyId,
            direction: entry.direction,
            amountPaise: entry.amountPaise,
            entryDate: entry.date,
            dueDate: resolvedDueDate,
            interestFreeTill,
            policySnapshot: effectivePolicy,
            note: entry.note || undefined,
            isOpeningBalance: false,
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

        set((s) => ({
          parties: [...s.parties, ...newParties],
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
          auditLogs: [audit, ...s.auditLogs],
        }));

        syncToServer(
          'IMPORT_OLD_ENTRIES',
          {
            bookId,
            newParties,
            removedOpeningTxIds: removedOpeningIds,
            newTransactions,
          },
          audit
        );

        return {
          ok: true,
          importedCount: newTransactions.length,
          matchedPartiesCount: plan.matchedPartiesCount,
          newPartiesCount: newParties.length,
          removedOpeningCount: removedOpeningIds.length,
          skippedDuplicates: plan.duplicateEntryCount,
        };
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
      partialize: (state) => ({
        books: state.books,
        activeBookId: state.activeBookId,
        parties: state.parties,
        transactions: state.transactions,
        adjustments: state.adjustments,
        cashbookEntries: state.cashbookEntries,
        expenseCategories: state.expenseCategories,
        auditLogs: state.auditLogs,
        purgedPartyIds: state.purgedPartyIds,
        purgedTxIds: state.purgedTxIds,
        importedCsvHashes: state.importedCsvHashes,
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
        return {
          ...currentState,
          ...persisted,
          books: mergedBooks,
          parties: sanitizedParties,
          activeBookId: mergedActiveBookId,
          autoSendMessage: persisted.autoSendDefaultV5
            ? Boolean(persisted.autoSendMessage)
            : true,
          messageChannel: persisted.autoSendDefaultV5
            ? persisted.messageChannel === 'sms'
              ? 'sms'
              : 'whatsapp'
            : 'whatsapp',
          autoSendDefaultV5: true,
          pendingSyncCount: typeof window !== 'undefined' ? readOfflineQueue().length : 0,
        };
      },
    }
  )
);
