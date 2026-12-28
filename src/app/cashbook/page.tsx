'use client';

import { useState, useMemo, useEffect, useRef } from 'react';
import { ArrowDownLeft, ArrowUpRight, Wallet, Plus, Trash2, X } from 'lucide-react';
import { useUdhaarStore } from '@/store/useUdhaarStore';
import { formatRupees, formatDateIN, formatTimeIN, todayIST } from '@/lib/format';
import { addDays } from '@/lib/interest/engine';
import { BottomNav } from '@/components/BottomNav';

export default function CashbookPage() {
  const {
    activeBookId,
    cashbookEntries,
    expenseCategories,
    addCashbookEntry,
    deleteCashbookEntry,
    addExpenseCategory,
    setModalOpen,
  } = useUdhaarStore();

  const [tab, setTab] = useState<'cashbook' | 'expenses'>('cashbook');
  const [dateFilter, setDateFilter] = useState<'today' | 'week' | 'month' | 'all' | 'custom'>('today');
  const [customDate, setCustomDate] = useState(todayIST());
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  const [modalKind, setModalKind] = useState<'in' | 'out' | 'expense' | null>(null);
  const [deletingEntryId, setDeletingEntryId] = useState<{
    id: string;
    label: string;
  } | null>(null);

  useEffect(() => {
    setModalOpen(Boolean(modalKind || deletingEntryId));
    return () => setModalOpen(false);
  }, [modalKind, deletingEntryId, setModalOpen]);
  const [amountRs, setAmountRs] = useState('');
  const [mode, setMode] = useState<'cash' | 'online'>('cash');
  const [date, setDate] = useState(todayIST());
  const [category, setCategory] = useState(expenseCategories[0] ?? 'Other');
  const [newCategory, setNewCategory] = useState('');
  const [note, setNote] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const savingRef = useRef(false);

  const bookEntries = useMemo(
    () => cashbookEntries.filter((e) => e.bookId === activeBookId),
    [cashbookEntries, activeBookId]
  );

  // Overall Cash in Hand & Online Balance
  const overall = useMemo(() => {
    let cashInHand = 0;
    let onlineBal = 0;
    let todayIn = 0;
    let todayOut = 0;
    const today = todayIST();

    for (const e of bookEntries) {
      const signed = e.kind === 'in' ? e.amountPaise : -e.amountPaise;
      if (e.mode === 'cash') cashInHand += signed;
      else onlineBal += signed;

      if (e.date === today) {
        if (e.kind === 'in') todayIn += e.amountPaise;
        else todayOut += e.amountPaise;
      }
    }
    return { cashInHand, onlineBal, todayIn, todayOut };
  }, [bookEntries]);

  const filtered = useMemo(() => {
    const today = todayIST();
    return bookEntries
      .filter((e) => {
        if (tab === 'expenses' && e.kind !== 'expense') return false;
        if (tab === 'expenses' && categoryFilter !== 'all' && e.category !== categoryFilter) {
          return false;
        }
        if (dateFilter === 'today') return e.date === today;
        if (dateFilter === 'week') return e.date >= addDays(today, -7) && e.date <= today;
        if (dateFilter === 'month') return e.date >= addDays(today, -30) && e.date <= today;
        if (dateFilter === 'custom') return e.date === customDate;
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  }, [bookEntries, tab, categoryFilter, dateFilter, customDate]);

  const totalFilteredExpenses = useMemo(
    () => filtered.filter((e) => e.kind === 'expense').reduce((s, e) => s + e.amountPaise, 0),
    [filtered]
  );

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (savingRef.current) return;
    const paise = Math.round((Number(amountRs) || 0) * 100);
    if (!modalKind || paise <= 0) return;
    savingRef.current = true;
    setIsSaving(true);

    let resolvedCategory = category;
    if (modalKind === 'expense' && newCategory.trim()) {
      resolvedCategory = newCategory.trim();
      addExpenseCategory(resolvedCategory);
    }

    addCashbookEntry({
      bookId: activeBookId,
      date,
      kind: modalKind,
      amountPaise: paise,
      mode,
      category: modalKind === 'expense' ? resolvedCategory : undefined,
      note: note.trim() || undefined,
    });
    setAmountRs('');
    setNewCategory('');
    setNote('');
    setModalKind(null);
    setIsSaving(false);
    savingRef.current = false;
  };

  return (
    <div className="min-h-screen bg-slate-50 pb-56">
      <header className="bg-slate-900 text-white px-4 pt-4 pb-5 rounded-b-2xl">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Wallet className="h-5 w-5 text-emerald-400" />
            <h1 className="text-base font-bold">Cashbook & Kharche</h1>
          </div>
          <div className="flex gap-1 bg-white/10 p-0.5 rounded-lg text-xs">
            <button
              onClick={() => setTab('cashbook')}
              className={`px-2.5 py-1 rounded-md font-semibold ${
                tab === 'cashbook' ? 'bg-white text-slate-900' : 'text-slate-200'
              }`}
            >
              Cashbook
            </button>
            <button
              onClick={() => setTab('expenses')}
              className={`px-2.5 py-1 rounded-md font-semibold ${
                tab === 'expenses' ? 'bg-white text-slate-900' : 'text-slate-200'
              }`}
            >
              Expenses
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="bg-white/10 border border-white/10 rounded-xl p-3">
            <div className="text-[11px] text-slate-300">Cash in Hand</div>
            <div className="text-lg font-extrabold text-emerald-300 mt-0.5">
              {formatRupees(overall.cashInHand)}
            </div>
            <div className="text-[10px] text-slate-300 mt-0.5">
              Online: {formatRupees(overall.onlineBal)}
            </div>
          </div>
          <div className="bg-white/10 border border-white/10 rounded-xl p-3">
            <div className="text-[11px] text-slate-300">Aaj ka Cashflow</div>
            <div className="flex items-center gap-2 mt-1 text-xs font-bold">
              <span className="text-emerald-300 flex items-center gap-0.5">
                <ArrowDownLeft className="h-3 w-3" /> {formatRupees(overall.todayIn)}
              </span>
              <span className="text-rose-300 flex items-center gap-0.5">
                <ArrowUpRight className="h-3 w-3" /> {formatRupees(overall.todayOut)}
              </span>
            </div>
          </div>
        </div>
      </header>

      <div className="p-4 space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'today', label: 'Aaj' },
              { id: 'week', label: '7 Din' },
              { id: 'month', label: '30 Din' },
              { id: 'all', label: 'All' },
              { id: 'custom', label: 'Date' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              onClick={() => setDateFilter(f.id)}
              className={`px-3 py-1 rounded-full text-xs font-semibold ${
                dateFilter === f.id
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-600 border border-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {dateFilter === 'custom' && (
          <input
            type="date"
            value={customDate}
            onChange={(e) => setCustomDate(e.target.value)}
            className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs"
          />
        )}

        {tab === 'expenses' && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5">
              <button
                onClick={() => setCategoryFilter('all')}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                  categoryFilter === 'all'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white text-slate-600 border border-slate-200'
                }`}
              >
                All Categories
              </button>
              {expenseCategories.map((c) => (
                <button
                  key={c}
                  onClick={() => setCategoryFilter(c)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                    categoryFilter === c
                      ? 'bg-emerald-600 text-white'
                      : 'bg-white text-slate-600 border border-slate-200'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
            <div className="bg-rose-50 border border-rose-200 rounded-xl px-3 py-2 flex items-center justify-between text-xs">
              <span className="font-semibold text-rose-800">Kul Kharcha (Selected):</span>
              <span className="font-extrabold text-rose-700">{formatRupees(totalFilteredExpenses)}</span>
            </div>
          </div>
        )}

        {filtered.length === 0 ? (
          <div className="text-center py-10 text-slate-500 text-xs bg-white rounded-xl border border-slate-200">
            Koi entry nahi mili.
          </div>
        ) : (
          <div className="space-y-2">
            {filtered.map((entry) => (
              <div
                key={entry.id}
                className="bg-white p-3.5 rounded-xl border border-slate-200 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        entry.kind === 'in'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      {entry.kind === 'in' ? 'IN' : entry.kind === 'expense' ? 'EXPENSE' : 'OUT'}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold uppercase">
                      {entry.mode}
                    </span>
                    {entry.category && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 text-[10px] font-semibold">
                        {entry.category}
                      </span>
                    )}
                    <span className="text-[11px] text-slate-400">
                      {formatDateIN(entry.date)}
                      {entry.createdAt ? ` • ${formatTimeIN(entry.createdAt)}` : ''}
                    </span>
                  </div>
                  {entry.note && <p className="text-xs text-slate-700 mt-1">{entry.note}</p>}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`font-bold text-sm ${
                      entry.kind === 'in' ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {entry.kind === 'in' ? '+' : '-'}{formatRupees(entry.amountPaise)}
                  </span>
                  <button
                    onClick={() =>
                      setDeletingEntryId({
                        id: entry.id,
                        label: `${entry.kind.toUpperCase()} • ${formatRupees(entry.amountPaise)} (${formatDateIN(entry.date)})`,
                      })
                    }
                    className="p-1 text-slate-400 hover:text-rose-600"
                    title="Delete"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="h-36 shrink-0" aria-hidden="true" />
      </div>

      {/* Action Buttons above BottomNav (reserves right slot for Glodu) */}
      <div className="fixed bottom-[59px] left-1/2 z-30 w-full max-w-md -translate-x-1/2 bg-white border-t border-slate-200 pl-3 pr-20 py-2 grid grid-cols-3 gap-1.5">
        <button
          onClick={() => {
            savingRef.current = false;
            setIsSaving(false);
            setModalKind('in');
          }}
          className="py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[11px] font-bold flex items-center justify-center gap-1"
        >
          <Plus className="h-3.5 w-3.5 shrink-0" /> Cash IN
        </button>
        <button
          onClick={() => {
            savingRef.current = false;
            setIsSaving(false);
            setModalKind('out');
          }}
          className="py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-[11px] font-bold flex items-center justify-center gap-1"
        >
          <Plus className="h-3.5 w-3.5 shrink-0" /> Cash OUT
        </button>
        <button
          onClick={() => {
            savingRef.current = false;
            setIsSaving(false);
            setCategory(expenseCategories[0] ?? 'Other');
            setModalKind('expense');
          }}
          className="py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-[11px] font-bold flex items-center justify-center gap-1"
        >
          <Plus className="h-3.5 w-3.5 shrink-0" /> Kharcha
        </button>
      </div>

      {modalKind && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md bg-white rounded-2xl p-5 shadow-xl space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                {modalKind === 'in'
                  ? 'Cash IN Entry'
                  : modalKind === 'out'
                  ? 'Cash OUT Entry'
                  : 'Naya Kharcha (Expense)'}
              </h2>
              <button onClick={() => setModalKind(null)} className="p-1 text-slate-400">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleAdd} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Amount (₹) *</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  autoFocus
                  value={amountRs}
                  onChange={(e) => setAmountRs(e.target.value)}
                  placeholder="0.00"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-lg font-bold"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(['cash', 'online'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    className={`py-2 rounded-lg text-xs font-semibold uppercase border ${
                      mode === m
                        ? 'bg-emerald-50 border-emerald-600 text-emerald-700'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
              {modalKind === 'expense' && (
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-slate-700">Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  >
                    {expenseCategories.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    placeholder="Ya nayi category banayein (optional)..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs"
                  />
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Note</label>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Details..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={isSaving}
                className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white rounded-xl font-bold text-sm"
              >
                {isSaving ? 'Save ho raha hai...' : 'Save'}
              </button>
            </form>
          </div>
        </div>
      )}

      {deletingEntryId && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md bg-white rounded-2xl p-5 shadow-xl space-y-3">
            <h2 className="text-base font-bold text-slate-900">Cashbook entry delete karein?</h2>
            <p className="text-xs text-slate-600">
              Kya aap pakka <strong>{deletingEntryId.label}</strong> ko delete karna chahte hain? Iska record Audit Log mein note ho jayega.
            </p>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeletingEntryId(null)}
                className="py-2.5 border border-slate-300 rounded-xl text-sm font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  deleteCashbookEntry(deletingEntryId.id);
                  setDeletingEntryId(null);
                }}
                className="py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-sm font-semibold"
              >
                Haan, Delete Karein
              </button>
            </div>
          </div>
        </div>
      )}

      <BottomNav />
    </div>
  );
}
