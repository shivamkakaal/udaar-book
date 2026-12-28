'use client';

import { useState, useMemo, useEffect, useRef, useDeferredValue } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Search,
  Plus,
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  ChevronRight,
  UserPlus,
  Wifi,
  WifiOff,
  RefreshCw,
  ArrowUpDown,
  Settings,
  X,
} from 'lucide-react';
import {
  useUdhaarStore,
  PartySortBy,
  Transaction,
  Adjustment,
  computePartyBalanceFromData,
} from '@/store/useUdhaarStore';
import { formatRupees, formatDateIN, todayIST, DEFAULT_UPI_ID, resolveUpiId } from '@/lib/format';
import { addDays } from '@/lib/interest/engine';
import { computeTrustScore } from '@/lib/trustScore';
import { BottomNav } from './BottomNav';
import { InstallPromptBanner } from './InstallPromptBanner';

export function DashboardClient() {
  const router = useRouter();
  const [syncWaitExpired, setSyncWaitExpired] = useState(false);

  const {
    books,
    activeBookId,
    setActiveBook,
    addBook,
    parties,
    transactions,
    adjustments,
    addParty,
    hydrateFromServer,
    syncNow,
    forceBypassFlushAndReload,
    syncStatus,
    syncError,
    syncJustCompleted,
    lastSyncAt,
    pendingSyncCount,
    isHydrated,
    hasLocalHydrated,
    csvImportProgress,
    syncProgress,
    partySortBy,
    setPartySortBy,
    setModalOpen,
  } = useUdhaarStore();

  useEffect(() => {
    if (typeof navigator !== 'undefined') {
      useUdhaarStore.setState({
        syncStatus: navigator.onLine ? 'connected' : 'offline',
      });
    }
    if (!useUdhaarStore.getState().csvImportProgress) {
      hydrateFromServer();
    }
    const fallbackTimer = setTimeout(() => setSyncWaitExpired(true), 8500);
    const onOnline = () => {
      useUdhaarStore.setState({ syncStatus: 'syncing', syncError: null });
      useUdhaarStore.getState().syncNow();
    };
    const onOffline = () => useUdhaarStore.setState({ syncStatus: 'offline' });
    const onVisibility = () => {
      if (
        document.visibilityState === 'visible' &&
        navigator.onLine &&
        !useUdhaarStore.getState().csvImportProgress
      ) {
        const st = useUdhaarStore.getState();
        if (st.syncStatus !== 'syncing' && (st.pendingSyncCount > 0 || st.syncStatus === 'error')) {
          st.syncNow();
        }
      }
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearTimeout(fallbackTimer);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [hydrateFromServer]);

  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<'all' | 'you_get' | 'you_give' | 'settled' | 'overdue' | 'archived'>('all');
  const [showAddParty, setShowAddParty] = useState(false);
  const [showAddBook, setShowAddBook] = useState(false);
  const [isSavingParty, setIsSavingParty] = useState(false);
  const savingPartyRef = useRef(false);

  useEffect(() => {
    setModalOpen(showAddParty || showAddBook);
    return () => setModalOpen(false);
  }, [showAddParty, showAddBook, setModalOpen]);

  const activeBook = books.find((b) => b.id === activeBookId) ?? books[0];

  // Add party form state
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newType, setNewType] = useState<'customer' | 'supplier'>('customer');
  const [newOpeningRs, setNewOpeningRs] = useState('');
  const [newOpeningDir, setNewOpeningDir] = useState<'gave' | 'got'>('gave');
  const [newAddress, setNewAddress] = useState('');
  const [newGstin, setNewGstin] = useState('');
  const [newDueDate, setNewDueDate] = useState('');
  const [newLimit, setNewLimit] = useState('');
  const [newInterestEnabled, setNewInterestEnabled] = useState(false);
  const [newGraceDays, setNewGraceDays] = useState(String(activeBook.defaultPolicy.graceValue));
  const [newRatePercent, setNewRatePercent] = useState(String(activeBook.defaultPolicy.ratePercent));
  const [duplicateConfirmed, setDuplicateConfirmed] = useState(false);

  // Add book form state
  const [bookName, setBookName] = useState('');
  const [bookShopName, setBookShopName] = useState('');
  const [bookUpi, setBookUpi] = useState(resolveUpiId(activeBook.upiId));
  const [bookPhone, setBookPhone] = useState(activeBook.phone || '');

  const deferredParties = useDeferredValue(parties);
  const deferredTransactions = useDeferredValue(transactions);
  const deferredAdjustments = useDeferredValue(adjustments);

  const bookParties = useMemo(
    () => deferredParties.filter((p) => p.bookId === activeBook.id),
    [deferredParties, activeBook.id]
  );

  // Show cached parties immediately when available so entries take 0s to open;
  // wait for IndexedDB local cache (~10ms) and initial sync when cache is empty (prevents ₹0 flash).
  const showInitialLoading =
    !hasLocalHydrated ||
    (bookParties.length === 0 &&
      (!isHydrated || syncStatus === 'syncing') &&
      syncStatus !== 'offline' &&
      !syncWaitExpired);

  const partySummaries = useMemo(() => {
    const today = todayIST();
    const txsByParty = new Map<string, Transaction[]>();
    for (const t of deferredTransactions) {
      if (t.bookId !== activeBook.id || t.isVoid || t.archivedFromUi) continue;
      let arr = txsByParty.get(t.partyId);
      if (!arr) {
        arr = [];
        txsByParty.set(t.partyId, arr);
      }
      arr.push(t);
    }

    const adjByParty = new Map<string, Adjustment[]>();
    for (const a of deferredAdjustments) {
      if (a.bookId !== activeBook.id) continue;
      let arr = adjByParty.get(a.partyId);
      if (!arr) {
        arr = [];
        adjByParty.set(a.partyId, arr);
      }
      arr.push(a);
    }

    return bookParties.map((p) => {
      const partyTxs = txsByParty.get(p.id) ?? [];
      const partyAdjs = adjByParty.get(p.id) ?? [];
      const balance = computePartyBalanceFromData(
        p,
        activeBook.defaultPolicy,
        partyTxs,
        partyAdjs,
        today
      );
      const trust = computeTrustScore(p, partyTxs, balance, today);
      let latestTxDate = '';
      for (const t of partyTxs) {
        if (t.entryDate > latestTxDate) latestTxDate = t.entryDate;
      }
      const latestActivity = latestTxDate || p.createdAt?.slice(0, 10) || '1970-01-01';
      return { party: p, balance, trust, latestActivity };
    });
  }, [bookParties, activeBook.id, activeBook.defaultPolicy, deferredTransactions, deferredAdjustments]);

  const topPrefetchKey = useMemo(
    () =>
      bookParties
        .filter((p) => !p.isArchived && !p.isDeleted)
        .slice(0, 5)
        .map((p) => p.id)
        .join(','),
    [bookParties]
  );

  useEffect(() => {
    if (!topPrefetchKey) return;
    for (const pid of topPrefetchKey.split(',')) {
      if (pid) router.prefetch(`/party/${pid}`);
    }
  }, [topPrefetchKey, router]);

  const filterKey = `${activeBook.id}:${tab}:${search}:${partySortBy}`;
  const [visibleLimitState, setVisibleLimitState] = useState({ key: '', count: 25 });
  const visibleLimit = visibleLimitState.key === filterKey ? visibleLimitState.count : 25;
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  const totals = useMemo(() => {
    let milega = 0;
    let denaHai = 0;
    let overdueCount = 0;
    let totalInterest = 0;

    for (const { party, balance } of partySummaries) {
      if (party.isArchived || party.isDeleted) continue;
      if (party.type === 'customer') {
        milega += balance.totalDuePaise;
        if (balance.isOverdue) overdueCount += 1;
      } else {
        denaHai += balance.totalDuePaise;
      }
      totalInterest += Math.max(0, balance.interestPaise);
    }
    return { milega, denaHai, overdueCount, totalInterest };
  }, [partySummaries]);

  const filtered = useMemo(() => {
    const list = partySummaries.filter(({ party, balance }) => {
      if (tab === 'archived') return Boolean(party.isArchived && !party.isDeleted);
      if (party.isArchived || party.isDeleted) return false;
      if (tab === 'you_get' && !(party.type === 'customer' && balance.totalDuePaise > 0)) return false;
      if (tab === 'you_give' && !(party.type === 'supplier' && balance.totalDuePaise > 0)) return false;
      if (tab === 'settled' && balance.totalDuePaise > 0) return false;
      if (tab === 'overdue' && !(party.type === 'customer' && balance.isOverdue)) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return party.name.toLowerCase().includes(q) || party.phone.includes(q);
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (partySortBy === 'highest') return b.balance.totalDuePaise - a.balance.totalDuePaise;
      if (partySortBy === 'least') return a.balance.totalDuePaise - b.balance.totalDuePaise;
      if (partySortBy === 'name') return a.party.name.localeCompare(b.party.name);
      if (partySortBy === 'oldest') return a.latestActivity.localeCompare(b.latestActivity);
      return b.latestActivity.localeCompare(a.latestActivity);
    });
  }, [partySummaries, tab, search, partySortBy]);

  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || filtered.length <= visibleLimit) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisibleLimitState((prev) => ({
            key: filterKey,
            count: (prev.key === filterKey ? prev.count : 25) + 25,
          }));
        }
      },
      { rootMargin: '240px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [filtered.length, visibleLimit, filterKey]);

  const duplicateNameParty = useMemo(() => {
    const normalized = newName.trim().toLowerCase();
    if (!normalized) return null;
    return (
      parties.find(
        (p) =>
          p.bookId === activeBook.id &&
          !p.isDeleted &&
          p.name.trim().toLowerCase() === normalized
      ) ?? null
    );
  }, [parties, activeBook.id, newName]);

  const openAddPartyModal = () => {
    savingPartyRef.current = false;
    setIsSavingParty(false);
    setDuplicateConfirmed(false);
    setNewInterestEnabled(false);
    setNewGraceDays(String(activeBook.defaultPolicy.graceValue));
    setNewRatePercent(String(activeBook.defaultPolicy.ratePercent));
    setShowAddParty(true);
  };

  const handleAddParty = (e: React.FormEvent) => {
    e.preventDefault();
    if (savingPartyRef.current) return;
    const cleanPhone = newPhone.replace(/\D/g, '');
    if (!newName.trim() || cleanPhone.length !== 10) return;
    if (duplicateNameParty && !duplicateConfirmed) return;
    savingPartyRef.current = true;
    setIsSavingParty(true);
    const openingPaise = newOpeningRs ? Math.round((Number(newOpeningRs) || 0) * 100) : 0;
    const newId = addParty({
      bookId: activeBook.id,
      type: newType,
      name: newName.trim(),
      phone: newPhone.trim(),
      address: newAddress.trim() || undefined,
      gstin: newGstin.trim() || undefined,
      dueDate: newDueDate || undefined,
      openingBalancePaise: openingPaise > 0 ? openingPaise : undefined,
      openingDirection: newOpeningDir,
      creditLimitPaise: newLimit ? Math.round(Number(newLimit) * 100) : undefined,
      interestOverride:
        newType === 'customer' && newInterestEnabled
          ? {
              interestEnabled: true,
              graceValue:
                newGraceDays.trim() === ''
                  ? activeBook.defaultPolicy.graceValue
                  : Math.max(0, Number(newGraceDays) || 0),
              graceUnit: 'days',
              ratePercent:
                newRatePercent.trim() === ''
                  ? activeBook.defaultPolicy.ratePercent
                  : Math.max(0, Number(newRatePercent) || 0),
              ratePeriod: 'monthly',
            }
          : { interestEnabled: false },
      reminderOptOut: false,
    });
    setNewName('');
    setNewPhone('');
    setNewOpeningRs('');
    setNewOpeningDir('gave');
    setNewAddress('');
    setNewGstin('');
    setNewDueDate('');
    setNewLimit('');
    setNewInterestEnabled(false);
    setNewGraceDays(String(activeBook.defaultPolicy.graceValue));
    setNewRatePercent(String(activeBook.defaultPolicy.ratePercent));
    setShowAddParty(false);
    router.push(`/party/${newId}`);
  };

  const handleAddBook = (e: React.FormEvent) => {
    e.preventDefault();
    if (!bookName.trim()) return;
    addBook({
      name: bookName.trim(),
      shopName: bookShopName.trim() || bookName.trim(),
      upiId: resolveUpiId(bookUpi),
      phone: bookPhone.trim(),
      defaultPolicy: activeBook.defaultPolicy,
      managerWaiverLimitPaise: activeBook.managerWaiverLimitPaise,
    });
    setBookName('');
    setBookShopName('');
    setShowAddBook(false);
  };

  const syncChipLabel =
    syncStatus === 'offline'
      ? `Offline${pendingSyncCount > 0 ? ` · ${pendingSyncCount}` : ''}`
      : syncStatus === 'syncing'
      ? syncProgress && syncProgress.total > 0
        ? `Syncing ${syncProgress.sent}/${syncProgress.total}`
        : `Syncing${pendingSyncCount > 0 ? ` · ${pendingSyncCount}` : '...'}`
      : syncStatus === 'error'
      ? `Sync Error${pendingSyncCount > 0 ? ` · ${pendingSyncCount}` : ''}`
      : pendingSyncCount > 0
      ? `${pendingSyncCount} pending`
      : syncJustCompleted
      ? 'Synced ✓'
      : lastSyncAt
      ? `Synced ${lastSyncAt}`
      : isHydrated
      ? 'Synced'
      : 'Online';

  return (
    <div className="flex flex-col min-h-screen bg-slate-50">
      {/* Clean Top Header: Logo + UdhaarBook + Sync Status Pill + Icons, Book Selector below */}
      <header className="bg-white px-4 pt-3.5 pb-3.5 border-b border-slate-100">
        <div className="flex items-start gap-2.5 mb-3">
          <img
            src="/logo.jpg"
            alt="UdhaarBook"
            className="h-9 w-9 rounded-xl object-cover border border-slate-200 shadow-xs shrink-0 mt-0.5"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                <span className="text-sm font-extrabold tracking-tight text-slate-900 shrink-0">
                  Udhaar<span className="text-emerald-600">Book</span>
                </span>
                <button
                  type="button"
                  onClick={() => syncNow()}
                  title="Sync Now"
                  className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                    syncStatus === 'offline' || pendingSyncCount > 0
                      ? 'bg-amber-50 text-amber-800 border border-amber-200'
                      : syncStatus === 'error'
                      ? 'bg-rose-50 text-rose-700 border border-rose-200'
                      : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  }`}
                >
                  {syncStatus === 'offline' ? (
                    <WifiOff className="h-2.5 w-2.5 shrink-0" />
                  ) : (
                    <Wifi className="h-2.5 w-2.5 shrink-0" />
                  )}
                  <span>{syncChipLabel}</span>
                </button>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => syncNow()}
                  title="Sync Now"
                  className="p-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
                </button>
                <Link
                  href="/settings"
                  title="Settings"
                  className="p-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700"
                >
                  <Settings className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 mt-0.5">
              <select
                value={activeBook.id}
                onChange={(e) => {
                  if (e.target.value === '__add_new__') {
                    setBookUpi(resolveUpiId(activeBook.upiId));
                    setBookPhone(activeBook.phone || '');
                    setShowAddBook(true);
                  } else {
                    setActiveBook(e.target.value);
                  }
                }}
                aria-label="Select book"
                className="text-xs font-semibold text-slate-700 bg-transparent focus:outline-none -ml-0.5 max-w-full truncate"
              >
                {books.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
                <option value="__add_new__">+ Add New Book</option>
              </select>

              {(pendingSyncCount > 0 || syncStatus === 'error' || syncStatus === 'syncing') && (
                <button
                  type="button"
                  onClick={() => syncNow()}
                  className="text-[11px] font-bold text-amber-800 underline shrink-0"
                >
                  Sync Now
                </button>
              )}
            </div>
          </div>
        </div>

        {csvImportProgress && (
          <div className="mb-3 px-3 py-2 bg-amber-50 border border-amber-200 rounded-xl text-[11px] font-semibold text-amber-900 flex items-center justify-between gap-2">
            <span className="truncate">
              Background import chal raha hai ({csvImportProgress.fileName}):{' '}
              {csvImportProgress.doneEntries}/{csvImportProgress.totalEntries}
            </span>
            <span className="shrink-0 font-bold">
              Batch {csvImportProgress.doneChunks}/{csvImportProgress.totalChunks}
            </span>
          </div>
        )}

        {syncStatus === 'syncing' && syncProgress && (
          <div className="mb-3 px-3 py-2 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-900 space-y-1.5">
            <div className="flex items-center justify-between gap-2 font-semibold">
              <span className="truncate">
                {syncProgress.label}
                {syncProgress.batchTotal
                  ? ` (Batch ${Math.min((syncProgress.batchDone ?? 0) + 1, syncProgress.batchTotal)}/${syncProgress.batchTotal})`
                  : ''}
              </span>
              <span className="shrink-0 font-bold">
                {syncProgress.total > 0
                  ? `${syncProgress.sent} gaye · ${syncProgress.remaining} bache`
                  : syncProgress.remaining > 0
                  ? `${syncProgress.remaining} bache`
                  : 'Syncing...'}
              </span>
            </div>
            {syncProgress.total > 0 && (
              <div className="w-full h-1.5 bg-amber-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-600 transition-all duration-300"
                  style={{
                    width: `${Math.min(100, Math.round((syncProgress.sent / syncProgress.total) * 100))}%`,
                  }}
                />
              </div>
            )}
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => void forceBypassFlushAndReload()}
                className="text-[10px] font-bold text-amber-950 underline"
              >
                Direct Queue Sync + Fresh Reload
              </button>
            </div>
          </div>
        )}

        {syncError && (
          <div className="mb-3 px-3 py-2 bg-rose-50 border border-rose-200 rounded-xl text-[11px] text-rose-700 space-y-1.5">
            <div className="flex items-start justify-between gap-2">
              <span className="break-words leading-snug">Sync fail: {syncError}</span>
              <button
                type="button"
                onClick={() => syncNow()}
                className="px-2 py-1 bg-rose-600 text-white rounded font-semibold shrink-0"
              >
                Sync Now
              </button>
            </div>
            <button
              type="button"
              onClick={() => void forceBypassFlushAndReload()}
              className="w-full py-1.5 bg-white border border-rose-300 hover:bg-rose-100 text-rose-800 rounded-lg font-bold text-[11px]"
            >
              Direct Batch Push + Local Cache Reset Karein
            </button>
          </div>
        )}

        {/* Paise Diye (Baaki Balance) / Paise Mile (Dena Hai) Totals - Big Papa-friendly cards */}
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-rose-50/80 border border-rose-200 rounded-2xl p-3.5">
            <div className="flex items-center gap-1 text-xs font-extrabold text-rose-700 mb-1">
              <ArrowDownLeft className="h-4 w-4 shrink-0" />
              <span>Baaki Balance</span>
            </div>
            {showInitialLoading ? (
              <div className="h-8 w-24 rounded-lg bg-rose-200/60 animate-pulse" />
            ) : (
              <div className="text-2xl font-extrabold text-rose-700 tracking-tight">
                {parties.length === 0 && syncStatus === 'error' ? '--' : formatRupees(totals.milega)}
              </div>
            )}
            <div className="text-[11px] text-rose-700/85 mt-0.5 font-semibold">
              Paise Lene Hain
              {!showInitialLoading && ` • Overdue: ${totals.overdueCount}`}
              {!showInitialLoading && totals.totalInterest > 0 ? ` (+${formatRupees(totals.totalInterest)} byaaj)` : ''}
            </div>
          </div>

          <div className="bg-emerald-50/80 border border-emerald-200 rounded-2xl p-3.5">
            <div className="flex items-center gap-1 text-xs font-extrabold text-emerald-700 mb-1">
              <ArrowUpRight className="h-4 w-4 shrink-0" />
              <span>Paise Dene Hain</span>
            </div>
            {showInitialLoading ? (
              <div className="h-8 w-24 rounded-lg bg-emerald-200/60 animate-pulse" />
            ) : (
              <div className="text-2xl font-extrabold text-emerald-700 tracking-tight">
                {parties.length === 0 && syncStatus === 'error' ? '--' : formatRupees(totals.denaHai)}
              </div>
            )}
            <div className="text-[11px] text-emerald-800/85 mt-0.5 font-semibold">
              You&apos;ll Give (Suppliers)
            </div>
          </div>
        </div>
      </header>

      <InstallPromptBanner />

      {/* Search, Sort & Filter */}
      <div className="px-4 pt-3 pb-2 space-y-2.5">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Customer ka naam ya number likhein..."
              className="w-full pl-10 pr-3 py-3 bg-white border border-slate-200 rounded-xl text-base focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>
          <div className="relative flex items-center bg-white border border-slate-200 rounded-xl px-2">
            <ArrowUpDown className="h-3.5 w-3.5 text-slate-500 mr-1 shrink-0" />
            <select
              value={partySortBy}
              onChange={(e) => setPartySortBy(e.target.value as PartySortBy)}
              aria-label="Sort parties"
              className="bg-transparent text-xs font-semibold text-slate-700 py-2 focus:outline-none"
            >
              <option value="recent">Recent</option>
              <option value="highest">Highest ₹</option>
              <option value="least">Least ₹</option>
              <option value="name">By Name</option>
              <option value="oldest">Oldest</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 pb-1">
          {(
            [
              { id: 'all', label: 'Sabhi' },
              { id: 'you_get', label: 'Paise Lene' },
              { id: 'you_give', label: 'Paise Dene' },
              { id: 'settled', label: 'Clear' },
              { id: 'overdue', label: showInitialLoading ? 'Overdue' : `Overdue (${totals.overdueCount})` },
              { id: 'archived', label: 'Archived' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
                tab === t.id
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'bg-white text-slate-600 border border-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Simple Khatabook-Style Party List: Naam, Last Date, Amount, Hara/Peela/Laal Nishan */}
      <div className="flex-1 px-4 space-y-2 pb-48">
        {showInitialLoading ? (
          <div className="text-center py-10 bg-white rounded-xl border border-slate-200 text-xs text-slate-500">
            Data load ho raha hai...
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-12 text-slate-500 text-sm bg-white rounded-xl border border-slate-200">
            Koi party nahi mili. Neeche Add Customer dabayein!
          </div>
        ) : (
          filtered.slice(0, visibleLimit).map(({ party, balance, trust, latestActivity }) => {
            const signalDot =
              party.type === 'supplier'
                ? 'bg-slate-400'
                : trust.signalColor === 'green'
                ? 'bg-emerald-500'
                : trust.signalColor === 'yellow'
                ? 'bg-amber-500'
                : 'bg-rose-600';

            return (
              <Link
                key={party.id}
                href={`/party/${party.id}`}
                className={`flex items-center justify-between p-4 rounded-xl border transition-colors ${
                  balance.isOverdue
                    ? 'bg-rose-50/40 border-rose-200 hover:border-rose-300'
                    : 'bg-white border-slate-200 hover:border-teal-300'
                }`}
              >
                <div className="min-w-0 flex-1 pr-3">
                  <div className="flex items-center gap-2">
                    <span
                      className={`h-3 w-3 rounded-full shrink-0 ${signalDot}`}
                      title={party.type === 'customer' ? trust.signalTitle : 'Supplier'}
                    />
                    <span
                      className={`font-bold text-base truncate ${
                        balance.isOverdue ? 'text-rose-700' : 'text-slate-900'
                      }`}
                    >
                      {party.name}
                    </span>
                    {balance.isOverdue && (
                      <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
                    )}
                  </div>
                  <div className="text-xs text-slate-500 mt-1 pl-5">
                    {latestActivity !== '1970-01-01' ? formatDateIN(latestActivity) : 'Naya'}
                    {' • '}
                    {party.type === 'customer' ? 'Customer' : 'Supplier'}
                    {balance.isOverdue && party.type === 'customer' && trust.pendingDays > 0 && (
                      <span className="text-rose-600 font-semibold"> • {trust.pendingDays}d pending</span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="text-right">
                    <div
                      className={`font-extrabold text-base ${
                        balance.totalDuePaise === 0
                          ? 'text-slate-500'
                          : party.type === 'customer'
                          ? 'text-rose-600'
                          : 'text-emerald-600'
                      }`}
                    >
                      {formatRupees(balance.totalDuePaise)}
                    </div>
                    <div className="text-[11px] font-semibold text-slate-500">
                      {balance.totalDuePaise === 0
                        ? 'Clear'
                        : party.type === 'customer'
                        ? 'Baaki Balance'
                        : 'Dena Hai'}
                    </div>
                    {balance.interestPaise > 0 && (
                      <div className="text-[10px] text-amber-700 font-semibold">
                        +{formatRupees(balance.interestPaise)} byaaj
                      </div>
                    )}
                  </div>
                  <ChevronRight className="h-5 w-5 text-slate-400" />
                </div>
              </Link>
            );
          })
        )}
        {filtered.length > visibleLimit && (
          <div ref={loadMoreRef} className="pt-2">
            <button
              type="button"
              onClick={() =>
                setVisibleLimitState({
                  key: filterKey,
                  count: visibleLimit + 25,
                })
              }
              className="w-full py-2.5 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl text-xs font-bold text-slate-700"
            >
              Aur Parties Dikhayein (+{Math.min(25, filtered.length - visibleLimit)} • Baaki {filtered.length - visibleLimit})
            </button>
          </div>
        )}
        <div className="h-36 shrink-0" aria-hidden="true" />
      </div>

      {/* Bottom Docked Add Customer Bar (leaves wide corner slot on right for Glodu above BottomNav) */}
      <div className="fixed bottom-[59px] left-1/2 -translate-x-1/2 z-30 w-full max-w-md bg-white/95 backdrop-blur border-t border-slate-200 pl-3 pr-20 py-2 flex items-center">
        <button
          onClick={openAddPartyModal}
          className="w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 rounded-xl shadow-sm font-bold text-sm transition-transform active:scale-95"
        >
          <UserPlus className="h-4 w-4" />
          <span>Add Customer</span>
        </button>
      </div>

      {/* Add New Book Modal */}
      {showAddBook && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md bg-white rounded-2xl p-5 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-slate-900">Nayi Book Banayein</h2>
              <button
                onClick={() => setShowAddBook(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleAddBook} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Book Name *</label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={bookName}
                  onChange={(e) => setBookName(e.target.value)}
                  placeholder="Jaise: Kathua Wholesale"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Shop Display Name (optional)
                </label>
                <input
                  type="text"
                  value={bookShopName}
                  onChange={(e) => setBookShopName(e.target.value)}
                  placeholder="Dukaan ka poora naam"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">UPI ID</label>
                <input
                  type="text"
                  value={bookUpi}
                  onChange={(e) => setBookUpi(e.target.value)}
                  placeholder={DEFAULT_UPI_ID}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs"
                />
              </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
                  <input
                    type="tel"
                    value={bookPhone}
                    onChange={(e) => setBookPhone(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="w-full bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 rounded-xl font-bold text-sm"
              >
                Create Book
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Add Party / Customer Modal */}
      {showAddParty && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-white rounded-2xl p-5 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-slate-900">Add Customer / Party</h2>
              <button
                onClick={() => setShowAddParty(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleAddParty} className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                {(['customer', 'supplier'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setNewType(t)}
                    className={`py-2 rounded-lg text-xs font-semibold border ${
                      newType === t
                        ? 'bg-teal-50 border-teal-600 text-teal-700'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    {t === 'customer' ? 'Customer (Grahak)' : 'Supplier (Vyapari)'}
                  </button>
                ))}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Naam *
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => {
                    setNewName(e.target.value);
                    setDuplicateConfirmed(false);
                  }}
                  placeholder="Jaise: Ramesh Kumar"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
                {duplicateNameParty && (
                  <div className="mt-2 bg-amber-50 border border-amber-300 rounded-xl p-2.5 space-y-1.5">
                    <div className="flex items-start gap-1.5 text-xs font-bold text-amber-900">
                      <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        &quot;{duplicateNameParty.name}&quot; naam ki party pehle se maujood hai
                        {duplicateNameParty.phone ? ` (${duplicateNameParty.phone})` : ''}.
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex items-center gap-1.5 text-xs font-semibold text-amber-950 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={duplicateConfirmed}
                          onChange={(e) => setDuplicateConfirmed(e.target.checked)}
                          className="h-3.5 w-3.5 accent-amber-600"
                        />
                        <span>Phir bhi nayi party banayein</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setShowAddParty(false);
                          router.push(`/party/${duplicateNameParty.id}`);
                        }}
                        className="text-[11px] font-bold text-teal-800 underline shrink-0"
                      >
                        Purani Kholein →
                      </button>
                    </div>
                  </div>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Mobile Number * (10 digits)
                </label>
                <input
                  type="tel"
                  inputMode="numeric"
                  required
                  minLength={10}
                  maxLength={10}
                  pattern="[0-9]{10}"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  placeholder="10-digit mobile"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>

              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Opening Balance (optional)
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={newOpeningRs}
                    onChange={(e) => setNewOpeningRs(e.target.value)}
                    placeholder="Amount ₹"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  />
                  <select
                    value={newOpeningDir}
                    onChange={(e) => setNewOpeningDir(e.target.value as 'gave' | 'got')}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-xs font-semibold bg-white"
                  >
                    <option value="gave">You Gave (Lena hai)</option>
                    <option value="got">You Got (Dena hai)</option>
                  </select>
                </div>
              </div>

              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700">Set Due Date (optional)</label>
                  {newDueDate && (
                    <button
                      type="button"
                      onClick={() => setNewDueDate('')}
                      className="text-[11px] text-rose-600 font-semibold"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {[7, 14, 30].map((d) => {
                    const target = addDays(todayIST(), d);
                    return (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setNewDueDate(target)}
                        className={`py-1.5 rounded-lg text-xs font-semibold border ${
                          newDueDate === target
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-white text-slate-700 border-slate-200'
                        }`}
                      >
                        {d} din
                      </button>
                    );
                  })}
                </div>
                <input
                  type="date"
                  value={newDueDate}
                  onChange={(e) => setNewDueDate(e.target.value)}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Address (optional)
                  </label>
                  <input
                    type="text"
                    value={newAddress}
                    onChange={(e) => setNewAddress(e.target.value)}
                    placeholder="Address"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    GSTIN (optional)
                  </label>
                  <input
                    type="text"
                    value={newGstin}
                    onChange={(e) => setNewGstin(e.target.value.toUpperCase())}
                    placeholder="01ABCDE1234F1Z5"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                  />
                </div>
              </div>
              {newType === 'customer' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Credit Limit (Rs, optional)
                    </label>
                    <input
                      type="number"
                      value={newLimit}
                      onChange={(e) => setNewLimit(e.target.value)}
                      placeholder="Jaise: 15000"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                    />
                  </div>

                  <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-2.5">
                    <label className="flex items-center justify-between text-xs font-semibold text-slate-800">
                      <span>Byaaj (Interest) lagwana hai?</span>
                      <input
                        type="checkbox"
                        checked={newInterestEnabled}
                        onChange={(e) => setNewInterestEnabled(e.target.checked)}
                        className="h-4 w-4 accent-teal-700"
                      />
                    </label>

                    {newInterestEnabled && (
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            Grace Period (Din)
                          </label>
                          <input
                            type="number"
                            min="0"
                            value={newGraceDays}
                            onChange={(e) => setNewGraceDays(e.target.value)}
                            placeholder={String(activeBook.defaultPolicy.graceValue)}
                            className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            Byaaj Rate (% / Mahina)
                          </label>
                          <input
                            type="number"
                            step="0.1"
                            min="0"
                            value={newRatePercent}
                            onChange={(e) => setNewRatePercent(e.target.value)}
                            placeholder={String(activeBook.defaultPolicy.ratePercent)}
                            className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}
              <button
                type="submit"
                disabled={isSavingParty}
                className="w-full bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white py-2.5 rounded-xl font-semibold text-sm flex items-center justify-center gap-1.5"
              >
                <Plus className="h-4 w-4" />
                {isSavingParty ? 'Save ho raha hai...' : 'Save Party'}
              </button>
            </form>
          </div>
        </div>
      )}

      <BottomNav />
    </div>
  );
}
