import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  computeInterestFreeTill,
  computeLedgerInterest,
} from '@/lib/interest/engine';
import {
  CreditEntry,
  InterestPolicySnapshot,
  PaymentEvent,
  WaiverEvent,
} from '@/lib/interest/types';
import { todayIST, MessageLanguage, MessageChannel } from '@/lib/format';

export type UserRole = 'owner' | 'manager' | 'staff' | 'ca';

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
  notes?: string;
  creditLimitPaise?: number;
  interestOverride?: Partial<InterestPolicySnapshot> | null;
  reminderOptOut: boolean;
  messageLanguage?: MessageLanguage;
  publicToken: string;
  promiseDate?: string;
  guarantorName?: string;
  guarantorPhone?: string;
  isArchived?: boolean;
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
  isVoid: boolean;
  voidReason?: string;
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

const INITIAL_BOOKS: Book[] = [
  {
    id: 'book-pgs',
    name: 'Premium General Store',
    shopName: 'Premium General Store, Kathua',
    upiId: 'shivam@upi',
    phone: '9876543210',
    defaultPolicy: DEFAULT_POLICY,
    managerWaiverLimitPaise: 500_00,
  },
  {
    id: 'book-kf',
    name: 'Kathua Fresh Online',
    shopName: 'Kathua Fresh',
    upiId: 'kathuafresh@upi',
    phone: '9876543210',
    defaultPolicy: { ...DEFAULT_POLICY, graceValue: 15 },
    managerWaiverLimitPaise: 300_00,
  },
];

const INITIAL_PARTIES: Party[] = [
  {
    id: 'p-rahul',
    bookId: 'book-pgs',
    type: 'customer',
    name: 'Rahul Sharma',
    phone: '9812345678',
    address: 'Ward 4, Kathua',
    creditLimitPaise: 15_000_00,
    reminderOptOut: false,
    publicToken: 'rahul-demo-token',
  },
  {
    id: 'p-aman',
    bookId: 'book-pgs',
    type: 'customer',
    name: 'Aman Verma',
    phone: '9876501234',
    address: 'Main Bazaar, Kathua',
    creditLimitPaise: 10_000_00,
    reminderOptOut: false,
    publicToken: 'aman-demo-token',
  },
  {
    id: 'p-suresh',
    bookId: 'book-pgs',
    type: 'supplier',
    name: 'Suresh Wholesale',
    phone: '9419100001',
    address: 'Jammu Mandi',
    reminderOptOut: true,
    publicToken: 'suresh-demo-token',
  },
];

const INITIAL_TRANSACTIONS: Transaction[] = [
  {
    id: 'tx-1',
    bookId: 'book-pgs',
    partyId: 'p-rahul',
    direction: 'gave',
    amountPaise: 10_000_00,
    entryDate: '2026-10-01',
    dueDate: '2026-10-31',
    interestFreeTill: '2026-10-31',
    policySnapshot: DEFAULT_POLICY,
    note: 'Monthly ration + dry fruits',
    isVoid: false,
    createdBy: 'Shivam (Owner)',
    createdAt: '2026-10-01T10:00:00Z',
  },
  {
    id: 'tx-2',
    bookId: 'book-pgs',
    partyId: 'p-aman',
    direction: 'gave',
    amountPaise: 4_500_00,
    entryDate: '2026-12-05',
    dueDate: '2027-01-04',
    interestFreeTill: '2027-01-04',
    policySnapshot: DEFAULT_POLICY,
    note: 'Kirana items',
    isVoid: false,
    createdBy: 'Shivam (Owner)',
    createdAt: '2026-12-05T14:30:00Z',
  },
  {
    id: 'tx-3',
    bookId: 'book-pgs',
    partyId: 'p-suresh',
    direction: 'got',
    amountPaise: 8_000_00,
    entryDate: '2026-12-10',
    dueDate: '2027-01-09',
    interestFreeTill: '2027-01-09',
    policySnapshot: { ...DEFAULT_POLICY, interestEnabled: false },
    note: 'Atta & oil stock',
    isVoid: false,
    createdBy: 'Shivam (Owner)',
    createdAt: '2026-12-10T11:00:00Z',
  },
];

interface UdhaarState {
  books: Book[];
  activeBookId: string;
  currentRole: UserRole;
  parties: Party[];
  transactions: Transaction[];
  adjustments: Adjustment[];
  auditLogs: AuditLog[];
  isHydrated: boolean;
  syncStatus: 'connected' | 'offline' | 'syncing';
  lastSyncAt: string | null;
  pendingSyncCount: number;
  isModalOpen: boolean;
  autoSendMessage: boolean;
  messageChannel: MessageChannel;

  setModalOpen: (open: boolean) => void;
  setMessageSettings: (settings: { autoSendMessage: boolean; messageChannel: MessageChannel }) => void;
  hydrateFromServer: () => Promise<void>;
  setActiveBook: (bookId: string) => void;
  setRole: (role: UserRole) => void;
  addBook: (book: Omit<Book, 'id'>) => string;
  updateBookPolicy: (bookId: string, policy: InterestPolicySnapshot, upiId?: string) => void;
  updateReminderSchedule: (bookId: string, schedule: ReminderSchedule) => void;
  addParty: (party: Omit<Party, 'id' | 'publicToken'>) => string;
  editParty: (
    partyId: string,
    updates: {
      name: string;
      phone: string;
      creditLimitPaise?: number;
      interestOverride?: Partial<InterestPolicySnapshot> | null;
      messageLanguage?: MessageLanguage;
    }
  ) => void;
  deleteParty: (partyId: string) => void;
  archiveParty: (partyId: string, archived: boolean) => void;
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
  }) => Transaction;
  voidTransaction: (txId: string, reason: string) => void;
  restoreTransaction: (txId: string) => void;
  permanentDeleteTransaction: (txId: string) => void;
  editTransaction: (
    txId: string,
    updates: { amountPaise: number; entryDate: string; note?: string }
  ) => void;
  addWaiver: (adj: Omit<Adjustment, 'id'>) => void;
  getPartyBalance: (partyId: string, asOfDate?: string) => PartyBalanceSummary;
}

const OFFLINE_QUEUE_KEY = 'udhaar_offline_queue';

type QueuedSyncItem = { type: string; payload: unknown; audit?: unknown };

let isFlushingQueue = false;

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

function enqueueSyncItem(item: QueuedSyncItem) {
  const existing = readOfflineQueue();
  existing.push(item);
  writeOfflineQueue(existing);
  useUdhaarStore.setState({
    pendingSyncCount: existing.length,
    ...(typeof navigator !== 'undefined' && !navigator.onLine ? { syncStatus: 'offline' } : {}),
  });
}

async function sendSyncItem(item: QueuedSyncItem): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return false;
  }
  try {
    const res = await fetch('/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function syncToServer(type: string, payload: unknown, audit?: unknown) {
  const item: QueuedSyncItem = { type, payload, audit };
  const ok = await sendSyncItem(item);
  if (!ok) {
    enqueueSyncItem(item);
  } else {
    useUdhaarStore.setState({
      syncStatus: 'connected',
      lastSyncAt: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
      pendingSyncCount: readOfflineQueue().length,
    });
  }
}

export async function flushOfflineQueue(): Promise<number> {
  if (typeof window === 'undefined') return 0;
  if (!navigator.onLine) {
    const count = readOfflineQueue().length;
    useUdhaarStore.setState({ pendingSyncCount: count, syncStatus: 'offline' });
    return count;
  }
  if (isFlushingQueue) {
    return readOfflineQueue().length;
  }
  const queue = readOfflineQueue();
  if (!queue.length) {
    useUdhaarStore.setState({ pendingSyncCount: 0 });
    return 0;
  }

  isFlushingQueue = true;
  try {
    const remaining: QueuedSyncItem[] = [];
    let failed = false;
    for (const item of queue) {
      if (failed) {
        remaining.push(item);
        continue;
      }
      const ok = await sendSyncItem(item);
      if (!ok) {
        failed = true;
        remaining.push(item);
      }
    }
    writeOfflineQueue(remaining);
    useUdhaarStore.setState({ pendingSyncCount: remaining.length });
    return remaining.length;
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
      auditLogs: [],
      isHydrated: false,
      syncStatus: 'connected',
      lastSyncAt: null,
      pendingSyncCount: 0,
      isModalOpen: false,
      autoSendMessage: true,
      messageChannel: 'whatsapp',

      setModalOpen: (open) => set({ isModalOpen: open }),
      setMessageSettings: ({ autoSendMessage, messageChannel }) =>
        set({ autoSendMessage, messageChannel }),

      hydrateFromServer: async () => {
        const currentPending = readOfflineQueue().length;
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          set({
            syncStatus: 'offline',
            pendingSyncCount: currentPending,
            isHydrated: true,
          });
          return;
        }

        set({ syncStatus: 'syncing', pendingSyncCount: currentPending });
        try {
          const remaining = await flushOfflineQueue();
          if (remaining > 0) {
            // Keep locally cached data intact so unsynced offline entries stay visible
            set({
              isHydrated: true,
              pendingSyncCount: remaining,
              syncStatus: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'connected',
            });
            return;
          }

          const res = await fetch('/api/sync');
          if (!res.ok) {
            set({
              syncStatus: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'connected',
              pendingSyncCount: readOfflineQueue().length,
              isHydrated: true,
            });
            return;
          }
          const data = await res.json();
          if (!data.books?.length) {
            set({
              isHydrated: true,
              syncStatus: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'connected',
              pendingSyncCount: readOfflineQueue().length,
            });
            return;
          }

      const books: Book[] = data.books.map((b: Record<string, unknown>) => ({
        id: String(b.id),
        name: String(b.name),
        shopName: String(b.shop_name),
        upiId: String(b.upi_id ?? 'shivam@upi'),
        phone: String(b.phone ?? ''),
        defaultPolicy: (b.default_policy as InterestPolicySnapshot) ?? DEFAULT_POLICY,
        managerWaiverLimitPaise: Number(b.manager_waiver_limit_paise ?? 50000),
      }));

      const existingPartyMap = new Map(get().parties.map((p) => [p.id, p]));
      const parties: Party[] = (data.parties ?? []).map((p: Record<string, unknown>) => {
        const prev = existingPartyMap.get(String(p.id));
        return {
          id: String(p.id),
          bookId: String(p.book_id),
          type: p.type as 'customer' | 'supplier',
          name: String(p.name),
          phone: String(p.phone ?? ''),
          address: p.address ? String(p.address) : undefined,
          creditLimitPaise: p.credit_limit_paise ? Number(p.credit_limit_paise) : undefined,
          interestOverride: (p.interest_override as Partial<InterestPolicySnapshot>) ?? null,
          reminderOptOut: Boolean(p.reminder_opt_out),
          messageLanguage: prev?.messageLanguage ?? 'hinglish',
          publicToken: String(p.id),
        };
      });

      const transactions: Transaction[] = (data.transactions ?? []).map((t: Record<string, unknown>) => ({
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
        billPhotoUrl: t.bill_photo_path ? String(t.bill_photo_path) : undefined,
        isVoid: Boolean(t.is_void),
        voidReason: t.void_reason ? String(t.void_reason) : undefined,
        createdBy: 'Owner',
        createdAt: String(t.created_at),
      }));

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

      const auditLogs: AuditLog[] = (data.auditLogs ?? []).map((l: Record<string, unknown>) => ({
        id: String(l.id),
        bookId: String(l.book_id),
        actorName: String(l.actor_name ?? 'Owner'),
        action: String(l.action),
        entityType: String(l.entity_type),
        entityId: String(l.entity_id ?? ''),
        details: String(l.reason ?? ''),
        createdAt: String(l.created_at),
      }));

      set({
        books,
        activeBookId: books[0].id,
        parties,
        transactions,
        adjustments,
        auditLogs,
        isHydrated: true,
        syncStatus: 'connected',
        pendingSyncCount: readOfflineQueue().length,
        lastSyncAt: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
      });
    } catch {
      set({
        isHydrated: true,
        pendingSyncCount: readOfflineQueue().length,
        syncStatus: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'connected',
      });
    }
  },

  setActiveBook: (bookId) => set({ activeBookId: bookId }),
  setRole: (currentRole) => set({ currentRole }),

  addBook: (book) => {
    const id = `book-${Date.now()}`;
    set((s) => ({
      books: [...s.books, { ...book, id }],
      activeBookId: id,
    }));
    return id;
  },

  updateBookPolicy: (bookId, policy, upiId) =>
    set((s) => ({
      books: s.books.map((b) =>
        b.id === bookId ? { ...b, defaultPolicy: policy, ...(upiId !== undefined ? { upiId } : {}) } : b
      ),
      auditLogs: [
        {
          id: `log-${Date.now()}`,
          bookId,
          actorName: `User (${s.currentRole})`,
          action: 'POLICY_UPDATED',
          entityType: 'book',
          entityId: bookId,
          details: `Updated default interest policy: ${policy.ratePercent}% ${policy.ratePeriod}, grace ${policy.graceValue} ${policy.graceUnit}`,
          createdAt: new Date().toISOString(),
        },
        ...s.auditLogs,
      ],
    })),

  updateReminderSchedule: (bookId, schedule) =>
    set((s) => ({
      books: s.books.map((b) =>
        b.id === bookId ? { ...b, reminderSchedule: schedule } : b
      ),
      auditLogs: [
        {
          id: `log-${Date.now()}`,
          bookId,
          actorName: `User (${s.currentRole})`,
          action: 'REMINDER_SCHEDULE_UPDATED',
          entityType: 'book',
          entityId: bookId,
          details: `Updated reminder schedule: ${schedule.overdueIntervals.join('/')} days, SMS fallback: ${schedule.smsFallback ? 'ON' : 'OFF'}`,
          createdAt: new Date().toISOString(),
        },
        ...s.auditLogs,
      ],
    })),

  setPromiseDate: (partyId, promiseDate) =>
    set((s) => {
      const party = s.parties.find((p) => p.id === partyId);
      if (!party) return s;
      return {
        parties: s.parties.map((p) =>
          p.id === partyId ? { ...p, promiseDate: promiseDate || undefined } : p
        ),
        auditLogs: [
          {
            id: `log-${Date.now()}`,
            bookId: party.bookId,
            actorName: `User (${s.currentRole})`,
            action: 'PROMISE_DATE_SET',
            entityType: 'party',
            entityId: partyId,
            details: `${party.name} promised payment on ${promiseDate || 'cleared'}`,
            createdAt: new Date().toISOString(),
          },
          ...s.auditLogs,
        ],
      };
    }),

  addParty: (party) => {
    const id = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `p-${Date.now()}`;
    const publicToken = id;
    const audit = {
      id: `log-${Date.now()}`,
      bookId: party.bookId,
      actorName: `User (${get().currentRole})`,
      action: 'PARTY_ADDED',
      entityType: 'party',
      entityId: id,
      details: `Added ${party.type}: ${party.name} (${party.phone})`,
      createdAt: new Date().toISOString(),
    };
    set((s) => ({
      parties: [...s.parties, { ...party, id, publicToken }],
      auditLogs: [audit, ...s.auditLogs],
    }));
    syncToServer('ADD_PARTY', { ...party, id }, audit);
    return id;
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
      syncToServer('EDIT_PARTY', { partyId, ...updates }, audit);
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
        details: `Deleted party ${party.name} (${party.phone})`,
        createdAt: new Date().toISOString(),
      };
      syncToServer('DELETE_PARTY', { partyId }, audit);
      return {
        parties: s.parties.filter((p) => p.id !== partyId),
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
      syncToServer('ARCHIVE_PARTY', { partyId, archived }, audit);
      return {
        parties: s.parties.map((p) => (p.id === partyId ? { ...p, isArchived: archived } : p)),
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
      syncToServer('LOG_REMINDER', { partyId, channel, kind, status: 'opened' }, audit);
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
      syncToServer('LOG_REMINDER', { partyId: target.entityId, status: 'sent' }, updated);
      return {
        auditLogs: s.auditLogs.map((l) => (l.id === logId ? updated : l)),
      };
    }),

  addTransaction: ({ bookId, partyId, direction, amountPaise, entryDate, dueDate, note, billPhotoUrl, voiceNoteUrl, paymentMode }) => {
    const state = get();
    const book = state.books.find((b) => b.id === bookId) ?? state.books[0];
    const party = state.parties.find((p) => p.id === partyId);
    const effectivePolicy: InterestPolicySnapshot = {
      ...book.defaultPolicy,
      ...(party?.interestOverride ?? {}),
    };

    const resolvedDueDate =
      dueDate ||
      computeInterestFreeTill(entryDate, entryDate, {
        graceValue: effectivePolicy.graceValue,
        graceUnit: effectivePolicy.graceUnit,
        graceFrom: 'entry_date',
      });

    const interestFreeTill = computeInterestFreeTill(entryDate, resolvedDueDate, effectivePolicy);

    const newTx: Transaction = {
      id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `tx-${Date.now()}`,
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

    set((s) => ({
      transactions: [newTx, ...s.transactions],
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
      syncToServer('VOID_TRANSACTION', { txId, reason }, audit);
      return {
        transactions: s.transactions.map((t) =>
          t.id === txId ? { ...t, isVoid: true, voidReason: reason } : t
        ),
        auditLogs: [audit, ...s.auditLogs],
      };
    }),

  restoreTransaction: (txId) =>
    set((s) => {
      const tx = s.transactions.find((t) => t.id === txId);
      if (!tx) return s;
      const audit = {
        id: `log-${Date.now()}`,
        bookId: tx.bookId,
        actorName: `User (${s.currentRole})`,
        action: 'ENTRY_RESTORED',
        entityType: 'transaction',
        entityId: txId,
        details: `Restored voided entry ₹${(tx.amountPaise / 100).toFixed(2)}`,
        createdAt: new Date().toISOString(),
      };
      syncToServer('RESTORE_TRANSACTION', { txId }, audit);
      return {
        transactions: s.transactions.map((t) =>
          t.id === txId ? { ...t, isVoid: false, voidReason: undefined } : t
        ),
        auditLogs: [audit, ...s.auditLogs],
      };
    }),

  permanentDeleteTransaction: (txId) =>
    set((s) => {
      const tx = s.transactions.find((t) => t.id === txId);
      if (!tx) return s;
      const audit = {
        id: `log-${Date.now()}`,
        bookId: tx.bookId,
        actorName: `User (${s.currentRole})`,
        action: 'ENTRY_PERMANENT_DELETED',
        entityType: 'transaction',
        entityId: txId,
        details: `Permanently deleted entry ₹${(tx.amountPaise / 100).toFixed(2)}`,
        createdAt: new Date().toISOString(),
      };
      syncToServer('PERMANENT_DELETE_TRANSACTION', { txId }, audit);
      return {
        transactions: s.transactions.filter((t) => t.id !== txId),
        auditLogs: [audit, ...s.auditLogs],
      };
    }),

  editTransaction: (txId, updates) =>
    set((s) => {
      const tx = s.transactions.find((t) => t.id === txId);
      if (!tx) return s;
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
      syncToServer('EDIT_TRANSACTION', { txId, ...updates }, audit);
      return {
        transactions: s.transactions.map((t) =>
          t.id === txId
            ? {
                ...t,
                amountPaise: updates.amountPaise,
                entryDate: updates.entryDate,
                note: updates.note,
              }
            : t
        ),
        auditLogs: [audit, ...s.auditLogs],
      };
    }),

  addWaiver: (adj) =>
    set((s) => ({
      adjustments: [{ ...adj, id: `adj-${Date.now()}` }, ...s.adjustments],
      auditLogs: [
        {
          id: `log-${Date.now()}`,
          bookId: adj.bookId,
          actorName: adj.createdBy,
          action: adj.type === 'waiver' ? 'INTEREST_WAIVED' : 'SETTLEMENT_DISCOUNT',
          entityType: 'adjustment',
          entityId: adj.transactionId,
          details: `${adj.type}: ₹${(adj.amountPaise / 100).toFixed(2)}. Reason: ${adj.reason}`,
          createdAt: new Date().toISOString(),
        },
        ...s.auditLogs,
      ],
    })),

  getPartyBalance: (partyId, asOfDate = todayIST()) => {
    const state = get();
    const party = state.parties.find((p) => p.id === partyId);
    const activeTxs = state.transactions.filter((t) => t.partyId === partyId && !t.isVoid);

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

    // For customers: 'gave' is credit given, 'got' is payment received.
    // For suppliers: 'got' is goods received on credit, 'gave' is payment made.
    const creditDir = party.type === 'customer' ? 'gave' : 'got';
    const paymentDir = party.type === 'customer' ? 'got' : 'gave';

    const creditEntries: CreditEntry[] = activeTxs
      .filter((t) => t.direction === creditDir)
      .map((t) => ({
        id: t.id,
        principalPaise: t.amountPaise,
        entryDate: t.entryDate,
        dueDate: t.dueDate,
        interestFreeTill: t.interestFreeTill,
        policy: t.policySnapshot,
      }));

    const paymentEvents: PaymentEvent[] = activeTxs
      .filter((t) => t.direction === paymentDir)
      .map((t) => ({
        id: t.id,
        date: t.entryDate,
        amountPaise: t.amountPaise,
      }));

    const waiverEvents: WaiverEvent[] = state.adjustments
      .filter((a) => a.partyId === partyId)
      .map((a) => ({
        id: a.id,
        date: a.date,
        entryId: a.transactionId,
        amountPaise: a.amountPaise,
        type: a.type,
        reason: a.reason,
      }));

    const ledgerStates = computeLedgerInterest(creditEntries, paymentEvents, waiverEvents, asOfDate);

    const principalPaise = ledgerStates.reduce((sum, st) => sum + st.outstandingPrincipalPaise, 0);
    const interestPaise = ledgerStates.reduce((sum, st) => sum + st.netInterestPaise, 0);
    const totalDuePaise = principalPaise + interestPaise;

    const openDueDates = creditEntries
      .filter((_, idx) => ledgerStates[idx].outstandingPrincipalPaise > 0)
      .map((e) => e.dueDate)
      .sort();

    const nextDueDate = openDueDates[0] ?? null;
    const isOverdue = nextDueDate !== null && nextDueDate < asOfDate && totalDuePaise > 0;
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
        auditLogs: state.auditLogs,
        autoSendMessage: state.autoSendMessage,
        messageChannel: state.messageChannel,
      }),
    }
  )
);
