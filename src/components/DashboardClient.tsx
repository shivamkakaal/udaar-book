'use client';

import { useState, useMemo, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  BookOpen,
  Search,
  Plus,
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  ChevronRight,
  UserPlus,
  Phone,
  MessageCircle,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useUdhaarStore } from '@/store/useUdhaarStore';
import { formatRupees, formatDateIN, buildWhatsAppUrl, buildReminderMessage } from '@/lib/format';
import { computeTrustScore } from '@/lib/trustScore';
import { BottomNav } from './BottomNav';
import { InstallPromptBanner } from './InstallPromptBanner';

export function DashboardClient() {
  const router = useRouter();
  const {
    books,
    activeBookId,
    setActiveBook,
    parties,
    transactions,
    adjustments,
    getPartyBalance,
    addParty,
    hydrateFromServer,
    syncStatus,
    lastSyncAt,
    pendingSyncCount,
    setModalOpen,
    logReminder,
  } = useUdhaarStore();

  useEffect(() => {
    if (typeof navigator !== 'undefined') {
      useUdhaarStore.setState({
        syncStatus: navigator.onLine ? 'connected' : 'offline',
      });
    }
    hydrateFromServer();
    const onOnline = () => {
      useUdhaarStore.setState({ syncStatus: 'connected' });
      hydrateFromServer();
    };
    const onOffline = () => useUdhaarStore.setState({ syncStatus: 'offline' });
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [hydrateFromServer]);

  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<'all' | 'customer' | 'supplier' | 'overdue' | 'archived'>('all');
  const [showAddParty, setShowAddParty] = useState(false);

  useEffect(() => {
    setModalOpen(showAddParty);
    return () => setModalOpen(false);
  }, [showAddParty, setModalOpen]);

  const activeBook = books.find((b) => b.id === activeBookId) ?? books[0];

  // Add party form state
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newType, setNewType] = useState<'customer' | 'supplier'>('customer');
  const [newLimit, setNewLimit] = useState('');
  const [newInterestEnabled, setNewInterestEnabled] = useState(false);
  const [newGraceDays, setNewGraceDays] = useState(String(activeBook.defaultPolicy.graceValue));
  const [newRatePercent, setNewRatePercent] = useState(String(activeBook.defaultPolicy.ratePercent));
  const bookParties = useMemo(
    () => parties.filter((p) => p.bookId === activeBook.id),
    [parties, activeBook.id]
  );

  const partySummaries = useMemo(() => {
    return bookParties.map((p) => {
      const balance = getPartyBalance(p.id);
      const trust = computeTrustScore(p, transactions, balance);
      return { party: p, balance, trust };
    });
  }, [bookParties, getPartyBalance, transactions, adjustments]);

  const totals = useMemo(() => {
    let milega = 0;
    let denaHai = 0;
    let overdueCount = 0;
    let totalInterest = 0;

    for (const { party, balance } of partySummaries) {
      if (party.isArchived) continue;
      if (party.type === 'customer') {
        milega += balance.totalDuePaise;
      } else {
        denaHai += balance.totalDuePaise;
      }
      if (balance.isOverdue) overdueCount += 1;
      totalInterest += balance.interestPaise;
    }
    return { milega, denaHai, overdueCount, totalInterest };
  }, [partySummaries]);

  const filtered = useMemo(() => {
    return partySummaries.filter(({ party, balance }) => {
      if (tab === 'archived') return Boolean(party.isArchived);
      if (party.isArchived) return false;
      if (tab === 'customer' && party.type !== 'customer') return false;
      if (tab === 'supplier' && party.type !== 'supplier') return false;
      if (tab === 'overdue' && !balance.isOverdue) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          party.name.toLowerCase().includes(q) ||
          party.phone.includes(q)
        );
      }
      return true;
    });
  }, [partySummaries, tab, search]);

  const handleAddParty = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPhone = newPhone.replace(/\D/g, '');
    if (!newName.trim() || cleanPhone.length !== 10) return;
    const newId = addParty({
      bookId: activeBook.id,
      type: newType,
      name: newName.trim(),
      phone: newPhone.trim(),
      creditLimitPaise: newLimit ? Math.round(Number(newLimit) * 100) : undefined,
      interestOverride:
        newType === 'customer'
          ? {
              interestEnabled: newInterestEnabled,
              graceValue: Math.max(0, Number(newGraceDays) || 0),
              graceUnit: 'days',
              ratePercent: Math.max(0, Number(newRatePercent) || 0),
              ratePeriod: 'monthly',
            }
          : { interestEnabled: false },
      reminderOptOut: false,
    });
    setNewName('');
    setNewPhone('');
    setNewLimit('');
    setNewInterestEnabled(false);
    setNewGraceDays(String(activeBook.defaultPolicy.graceValue));
    setNewRatePercent(String(activeBook.defaultPolicy.ratePercent));
    setShowAddParty(false);
    router.push(`/party/${newId}`);
  };

  return (
    <div className="flex flex-col min-h-screen bg-slate-50">
      {/* Header & Book Switcher - UdhaarBook Brand Theme */}
      <header className="bg-white px-4 pt-4 pb-4 border-b border-slate-100">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <img
              src="/logo.jpg"
              alt="UdhaarBook"
              className="h-10 w-10 rounded-xl object-cover border border-slate-200 shadow-xs"
            />
            <div>
              <div className="text-sm font-extrabold tracking-tight text-slate-900">
                Udhaar<span className="text-emerald-600">Book</span>
              </div>
              <select
                value={activeBook.id}
                onChange={(e) => setActiveBook(e.target.value)}
                className="text-xs font-semibold text-slate-600 bg-transparent focus:outline-none -ml-0.5"
              >
                {books.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                syncStatus !== 'offline'
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border border-amber-200'
              }`}
            >
              {syncStatus !== 'offline' ? <Wifi className="h-2.5 w-2.5" /> : <WifiOff className="h-2.5 w-2.5" />}
              {syncStatus !== 'offline' ? (
                lastSyncAt ? `Synced ${lastSyncAt}` : 'Online'
              ) : pendingSyncCount > 0 ? (
                `Offline (${pendingSyncCount})`
              ) : (
                'Offline'
              )}
            </span>
          </div>
        </div>

        {/* Summary Cards */}
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-rose-50/70 border border-rose-100 rounded-2xl p-3.5">
            <div className="flex items-center gap-1 text-xs font-semibold text-rose-600 mb-1">
              <ArrowDownLeft className="h-3.5 w-3.5" />
              <span>Aapko Milega</span>
            </div>
            <div className="text-xl font-extrabold text-rose-700 tracking-tight">
              {formatRupees(totals.milega)}
            </div>
            {totals.totalInterest > 0 && (
              <div className="text-[11px] text-rose-600/80 mt-0.5 font-medium">
                +{formatRupees(totals.totalInterest)} byaaj
              </div>
            )}
          </div>

          <div className="bg-emerald-50/70 border border-emerald-100 rounded-2xl p-3.5">
            <div className="flex items-center gap-1 text-xs font-semibold text-emerald-600 mb-1">
              <ArrowUpRight className="h-3.5 w-3.5" />
              <span>Aapko Dena Hai</span>
            </div>
            <div className="text-xl font-extrabold text-emerald-700 tracking-tight">
              {formatRupees(totals.denaHai)}
            </div>
            <div className="text-[11px] text-emerald-700/80 mt-0.5 font-medium">
              Overdue: {totals.overdueCount} parties
            </div>
          </div>
        </div>
      </header>

      <InstallPromptBanner />

      {/* Aaj Ka Collection Queue */}
      {(() => {
        const dueToday = partySummaries.filter(
          (x) => !x.party.isArchived && x.party.type === 'customer' && (x.balance.isOverdue || x.party.promiseDate) && x.balance.totalDuePaise > 0
        );
        if (dueToday.length === 0) return null;
        return (
          <div className="mx-4 mt-3 bg-amber-50/80 border border-amber-200 rounded-2xl p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-amber-900">
                Aaj Ka Collection ({dueToday.length})
              </span>
              <span className="text-[11px] font-semibold text-amber-700">1-Tap Follow-up</span>
            </div>
            <div className="space-y-1.5">
              {dueToday.slice(0, 3).map(({ party, balance, trust }) => {
                const msg = buildReminderMessage({
                  language: party.messageLanguage ?? 'hinglish',
                  partyName: party.name,
                  balancePaise: balance.totalDuePaise,
                });
                return (
                  <div key={party.id} className="flex items-center justify-between bg-white px-2.5 py-2 rounded-xl border border-amber-100">
                    <div className="min-w-0 pr-2">
                      <div className="text-xs font-bold text-slate-900 truncate">{party.name}</div>
                      <div className="text-[10px] text-rose-600 font-medium">
                        {formatRupees(balance.totalDuePaise)} • {trust.overdueDays > 0 ? `${trust.overdueDays}d overdue` : 'Promise today'}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <a href={`tel:${party.phone}`} className="p-1.5 bg-slate-100 text-slate-700 rounded-lg">
                        <Phone className="h-3.5 w-3.5" />
                      </a>
                      <a
                        href={buildWhatsAppUrl(party.phone, msg)}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => logReminder(activeBook.id, party.id, party.name, 'whatsapp')}
                        className="p-1.5 bg-emerald-100 text-emerald-700 rounded-lg"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* Search & Filter */}
      <div className="px-4 pt-3 pb-2 space-y-2.5">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Naam ya phone number search karein..."
            className="w-full pl-9 pr-3 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
        </div>

        <div className="flex flex-wrap gap-1.5 pb-1">
          {(
            [
              { id: 'all', label: 'Sabhi' },
              { id: 'customer', label: 'Customers' },
              { id: 'supplier', label: 'Suppliers' },
              { id: 'overdue', label: `Overdue (${totals.overdueCount})` },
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

      {/* Party List */}
      <div className="flex-1 px-4 space-y-2.5 pb-56">
        {filtered.length === 0 ? (
          <div className="text-center py-12 text-slate-500 text-sm bg-white rounded-xl border border-slate-200">
            Koi party nahi mili. Naya customer add karein!
          </div>
        ) : (
          filtered.map(({ party, balance, trust }) => (
            <Link
              key={party.id}
              href={`/party/${party.id}`}
              className="flex items-center justify-between bg-white p-3.5 rounded-xl border border-slate-200 hover:border-teal-300 transition-colors"
            >
              <div className="min-w-0 flex-1 pr-3">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-semibold text-slate-900 truncate">
                    {party.name}
                  </span>
                  {party.type === 'customer' && (
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                        trust.label === 'Trusted'
                          ? 'bg-emerald-100 text-emerald-800'
                          : trust.label === 'Average'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {trust.label} ({trust.score})
                    </span>
                  )}
                  {balance.isOverdue && (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-100 text-rose-700">
                      <AlertTriangle className="h-2.5 w-2.5" />
                      Overdue
                    </span>
                  )}
                  {balance.isOverLimit && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-800">
                      Limit Paar
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  {party.phone} • {party.type === 'customer' ? 'Customer' : 'Supplier'}
                </div>
                {balance.nextDueDate && balance.totalDuePaise > 0 && (
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Due: {formatDateIN(balance.nextDueDate)}
                    {trust.overdueDays > 0 && (
                      <span className="text-rose-600 font-semibold"> • {trust.overdueDays}d late</span>
                    )}
                    {party.promiseDate && (
                      <span className="text-indigo-600 font-semibold"> • Promise: {formatDateIN(party.promiseDate)}</span>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                <div className="text-right">
                  <div
                    className={`font-bold text-sm ${
                      party.type === 'customer' ? 'text-rose-600' : 'text-emerald-600'
                    }`}
                  >
                    {formatRupees(balance.totalDuePaise)}
                  </div>
                  {balance.interestPaise > 0 && (
                    <div className="text-[10px] text-amber-700 font-medium">
                      +{formatRupees(balance.interestPaise)} byaaj
                    </div>
                  )}
                </div>
                <ChevronRight className="h-4 w-4 text-slate-400" />
              </div>
            </Link>
          ))
        )}
      </div>

      {/* Floating Add Party Button */}
      <button
        onClick={() => setShowAddParty(true)}
        className="fixed bottom-20 right-4 md:right-[calc(50%-13rem)] z-30 flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-3 rounded-full shadow-lg font-semibold text-sm transition-transform active:scale-95"
      >
        <UserPlus className="h-4 w-4" />
        <span>Naya Party</span>
      </button>

      {/* Add Party Modal */}
      {showAddParty && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md bg-white rounded-2xl p-5 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-slate-900">Naya Party Add Karein</h2>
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
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Jaise: Rahul Sharma"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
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
                            placeholder="30"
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
                            placeholder="5"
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
                className="w-full bg-teal-700 hover:bg-teal-800 text-white py-2.5 rounded-xl font-semibold text-sm flex items-center justify-center gap-1.5"
              >
                <Plus className="h-4 w-4" />
                Save Party
              </button>
            </form>
          </div>
        </div>
      )}

      <BottomNav />
    </div>
  );
}
