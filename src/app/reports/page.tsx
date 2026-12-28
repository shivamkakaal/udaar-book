'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  TrendingUp,
  MessageCircle,
  Printer,
  FileSpreadsheet,
} from 'lucide-react';
import {
  useUdhaarStore,
  Transaction,
  Adjustment,
  computePartyBalanceFromData,
} from '@/store/useUdhaarStore';
import {
  formatRupees,
  formatDateIN,
  formatTimeIN,
  buildWhatsAppUrl,
  buildReminderMessage,
  todayIST,
  SHOP_DISPLAY_NAME,
  resolveUpiId,
} from '@/lib/format';
import { addDays } from '@/lib/interest/engine';
import { computeTrustScore } from '@/lib/trustScore';
import { BottomNav } from '@/components/BottomNav';

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.style.display = 'none';
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ReportsContent() {
  const {
    parties,
    books,
    transactions,
    adjustments,
    cashbookEntries,
    purgedPartyIds,
    activeBookId,
    hydrateFromServer,
    isHydrated,
    syncStatus,
  } = useUdhaarStore();
  const [visibleDefaultersLimit, setVisibleDefaultersLimit] = useState(25);
  const [syncWaitExpired, setSyncWaitExpired] = useState(false);
  useEffect(() => {
    hydrateFromServer();
    const timer = setTimeout(() => setSyncWaitExpired(true), 6500);
    return () => clearTimeout(timer);
  }, [hydrateFromServer]);
  const activeBook = books.find((b) => b.id === activeBookId) ?? books[0];
  const resolvedBookId = activeBook?.id ?? activeBookId;
  const effectiveUpiId = resolveUpiId(activeBook?.upiId);
  const showInitialLoading =
    (!isHydrated || (parties.length === 0 && syncStatus === 'syncing')) &&
    syncStatus !== 'offline' &&
    !syncWaitExpired;

  const [reportTab, setReportTab] = useState<'transactions' | 'cashbook'>('transactions');
  const [period, setPeriod] = useState<'last_30' | 'this_month' | 'last_month' | 'custom'>('last_30');
  const [customFrom, setCustomFrom] = useState(addDays(todayIST(), -30));
  const [customTo, setCustomTo] = useState(todayIST());
  const [partyFilter, setPartyFilter] = useState<string>('all');
  const [txTypeFilter, setTxTypeFilter] = useState<'all' | 'gave' | 'got'>('all');
  const [cbTypeFilter, setCbTypeFilter] = useState<'all' | 'in' | 'out' | 'expense'>('all');

  const dateRange = useMemo(() => {
    const today = todayIST();
    if (period === 'last_30') {
      return { from: addDays(today, -30), to: today };
    }
    if (period === 'this_month') {
      return { from: `${today.slice(0, 7)}-01`, to: today };
    }
    if (period === 'last_month') {
      const [y, m] = today.split('-').map(Number);
      const firstThisMonth = new Date(Date.UTC(y, m - 1, 1));
      const lastPrevMonth = new Date(firstThisMonth.getTime() - 86400000);
      const firstPrevMonth = new Date(Date.UTC(lastPrevMonth.getUTCFullYear(), lastPrevMonth.getUTCMonth(), 1));
      return {
        from: firstPrevMonth.toISOString().slice(0, 10),
        to: lastPrevMonth.toISOString().slice(0, 10),
      };
    }
    return { from: customFrom, to: customTo };
  }, [period, customFrom, customTo]);

  const partyMap = useMemo(() => new Map(parties.map((p) => [p.id, p])), [parties]);

  const activeBookParties = useMemo(() => {
    const purgedSet = new Set(purgedPartyIds);
    return parties.filter(
      (p) => p.bookId === resolvedBookId && !p.isArchived && !p.isDeleted && !purgedSet.has(p.id)
    );
  }, [parties, resolvedBookId, purgedPartyIds]);

  const effectivePartyFilter =
    partyFilter === 'all' || activeBookParties.some((p) => p.id === partyFilter)
      ? partyFilter
      : 'all';

  const selectedParty =
    effectivePartyFilter !== 'all' ? partyMap.get(effectivePartyFilter) ?? null : null;

  const filteredTransactions = useMemo(() => {
    const purgedSet = new Set(purgedPartyIds);
    return transactions
      .filter((t) => {
        if (t.bookId !== resolvedBookId || t.archivedFromUi) return false;
        const party = partyMap.get(t.partyId);
        if (!party || party.isArchived || party.isDeleted || purgedSet.has(party.id)) return false;
        if (t.entryDate < dateRange.from || t.entryDate > dateRange.to) return false;
        if (effectivePartyFilter !== 'all' && t.partyId !== effectivePartyFilter) return false;
        if (txTypeFilter !== 'all' && t.direction !== txTypeFilter) return false;
        return true;
      })
      .sort((a, b) => b.entryDate.localeCompare(a.entryDate));
  }, [transactions, resolvedBookId, partyMap, purgedPartyIds, dateRange, effectivePartyFilter, txTypeFilter]);

  const filteredCashbook = useMemo(() => {
    return cashbookEntries
      .filter((c) => {
        if (c.bookId !== resolvedBookId) return false;
        if (c.date < dateRange.from || c.date > dateRange.to) return false;
        if (cbTypeFilter !== 'all' && c.kind !== cbTypeFilter) return false;
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [cashbookEntries, resolvedBookId, dateRange, cbTypeFilter]);

  const collectionStats = useMemo(() => {
    let cash = 0;
    let upi = 0;
    let bank = 0;
    for (const tx of filteredTransactions) {
      if (tx.isVoid || tx.direction !== 'got') continue;
      const party = partyMap.get(tx.partyId);
      if (party?.type !== 'customer') continue;
      if (tx.paymentMode === 'upi') upi += tx.amountPaise;
      else if (tx.paymentMode === 'bank') bank += tx.amountPaise;
      else cash += tx.amountPaise;
    }
    return { total: cash + upi + bank, cash, upi, bank };
  }, [filteredTransactions, partyMap]);

  const cashbookTotals = useMemo(() => {
    let totalIn = 0;
    let totalOut = 0;
    let totalExpense = 0;
    for (const c of filteredCashbook) {
      if (c.kind === 'in') totalIn += c.amountPaise;
      else if (c.kind === 'expense') totalExpense += c.amountPaise;
      else totalOut += c.amountPaise;
    }
    return { totalIn, totalOut, totalExpense, net: totalIn - totalOut - totalExpense };
  }, [filteredCashbook]);

  const bookCustomers = useMemo(
    () => activeBookParties.filter((p) => p.type === 'customer'),
    [activeBookParties]
  );

  const summaryCustomers = useMemo(
    () =>
      effectivePartyFilter === 'all'
        ? bookCustomers
        : bookCustomers.filter((p) => p.id === effectivePartyFilter),
    [bookCustomers, effectivePartyFilter]
  );

  const defaulters = useMemo(() => {
    const today = todayIST();
    const txsByParty = new Map<string, Transaction[]>();
    for (const t of transactions) {
      if (t.bookId !== resolvedBookId || t.isVoid || t.archivedFromUi) continue;
      let arr = txsByParty.get(t.partyId);
      if (!arr) {
        arr = [];
        txsByParty.set(t.partyId, arr);
      }
      arr.push(t);
    }
    const adjByParty = new Map<string, Adjustment[]>();
    for (const a of adjustments) {
      if (a.bookId !== resolvedBookId) continue;
      let arr = adjByParty.get(a.partyId);
      if (!arr) {
        arr = [];
        adjByParty.set(a.partyId, arr);
      }
      arr.push(a);
    }
    return summaryCustomers
      .map((p) => {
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
        return { party: p, balance, trust };
      })
      .filter((x) => x.balance.totalDuePaise > 0)
      .sort((a, b) => b.balance.totalDuePaise - a.balance.totalDuePaise);
  }, [summaryCustomers, transactions, adjustments, resolvedBookId, activeBook.defaultPolicy]);

  const ageing = useMemo(() => {
    const buckets = { '0-15': 0, '16-30': 0, '31-60': 0, '60+': 0 };
    for (const d of defaulters) {
      buckets['0-15'] += d.trust.ageingByEntry['0-15'];
      buckets['16-30'] += d.trust.ageingByEntry['16-30'];
      buckets['31-60'] += d.trust.ageingByEntry['31-60'];
      buckets['60+'] += d.trust.ageingByEntry['60+'];
    }
    return buckets;
  }, [defaulters]);

  const totalPrincipal = Math.max(
    0,
    defaulters.reduce((s, d) => s + Math.max(0, d.balance.principalPaise), 0)
  );
  const totalInterest = Math.max(
    0,
    defaulters.reduce((s, d) => s + Math.max(0, d.balance.interestPaise), 0)
  );

  const handleExportCsv = () => {
    if (reportTab === 'transactions') {
      const rows = [
        ['Date', 'Time', 'Party', 'Phone', 'Type', 'Amount (Rs)', 'Mode', 'Note', 'Status'],
        ...filteredTransactions.map((t) => {
          const p = partyMap.get(t.partyId);
          return [
            t.entryDate,
            formatTimeIN(t.createdAt),
            p?.name ?? 'Unknown',
            p?.phone ?? '',
            t.direction === 'gave' ? 'Maine Diya' : 'Maine Liya',
            (t.amountPaise / 100).toFixed(2),
            t.paymentMode ?? '-',
            t.note ?? '',
            t.isVoid ? 'Voided' : 'Active',
          ];
        }),
      ];
      const csv =
        '\uFEFF' +
        rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
      triggerDownload(
        new Blob([csv], { type: 'text/csv;charset=utf-8;' }),
        `kathua-fresh-transactions-${todayIST()}.csv`
      );
      return;
    }

    const rows = [
      ['Date', 'Time', 'Type', 'Mode', 'Category', 'Amount (Rs)', 'Note'],
      ...filteredCashbook.map((c) => [
        c.date,
        formatTimeIN(c.createdAt),
        c.kind.toUpperCase(),
        c.mode.toUpperCase(),
        c.category ?? '-',
        (c.amountPaise / 100).toFixed(2),
        c.note ?? '',
      ]),
    ];
    const csv =
      '\uFEFF' +
      rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    triggerDownload(
      new Blob([csv], { type: 'text/csv;charset=utf-8;' }),
      `kathua-fresh-cashbook-${todayIST()}.csv`
    );
  };

  const handleExportPdf = async () => {
    const [{ jsPDF }, { default: autoTable }] = await Promise.all([
      import('jspdf'),
      import('jspdf-autotable'),
    ]);
    const formatRsAscii = (paise: number) =>
      `Rs. ${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

    const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    doc.setFontSize(16);
    doc.text(`${SHOP_DISPLAY_NAME} - ${reportTab === 'transactions' ? 'Transaction Report' : 'Cashbook Report'}`, 40, 42);
    doc.setFontSize(10);
    doc.text(`Period: ${formatDateIN(dateRange.from)} to ${formatDateIN(dateRange.to)}`, 40, 60);

    if (reportTab === 'transactions') {
      autoTable(doc, {
        startY: 76,
        head: [['Date & Time', 'Party', 'Type', 'Amount', 'Mode', 'Note', 'Status']],
        body: filteredTransactions.map((t) => [
          `${formatDateIN(t.entryDate)}${t.createdAt ? `, ${formatTimeIN(t.createdAt)}` : ''}`,
          partyMap.get(t.partyId)?.name ?? 'Unknown',
          t.direction === 'gave' ? 'Maine Diya' : 'Maine Liya',
          formatRsAscii(t.amountPaise),
          t.paymentMode?.toUpperCase() ?? '-',
          t.note ?? '-',
          t.isVoid ? 'Voided' : 'Active',
        ]),
        styles: { fontSize: 8, cellPadding: 4 },
        headStyles: { fillColor: [15, 118, 110] },
      });
      doc.save(`kathua-fresh-transactions-${todayIST()}.pdf`);
    } else {
      autoTable(doc, {
        startY: 76,
        head: [['Date & Time', 'Type', 'Mode', 'Category', 'Amount', 'Note']],
        body: filteredCashbook.map((c) => [
          `${formatDateIN(c.date)}${c.createdAt ? `, ${formatTimeIN(c.createdAt)}` : ''}`,
          c.kind.toUpperCase(),
          c.mode.toUpperCase(),
          c.category ?? '-',
          formatRsAscii(c.amountPaise),
          c.note ?? '-',
        ]),
        styles: { fontSize: 8, cellPadding: 4 },
        headStyles: { fillColor: [15, 23, 42] },
      });
      doc.save(`kathua-fresh-cashbook-${todayIST()}.pdf`);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 pb-44">
      <header className="bg-teal-700 text-white px-4 py-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-base font-bold">Reports & Export</h1>
            <p className="text-xs text-teal-100">Transaction & Cashbook Reports</p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleExportPdf}
              className="flex items-center gap-1 bg-teal-800 hover:bg-teal-900 px-2.5 py-1.5 rounded-lg text-xs font-semibold"
            >
              <Printer className="h-3.5 w-3.5" />
              PDF
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="flex items-center gap-1 bg-teal-800 hover:bg-teal-900 px-2.5 py-1.5 rounded-lg text-xs font-semibold"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Excel
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1 bg-teal-800/70 p-1 rounded-xl text-xs">
          <button
            onClick={() => setReportTab('transactions')}
            className={`py-1.5 rounded-lg font-semibold ${
              reportTab === 'transactions' ? 'bg-white text-teal-900' : 'text-teal-100'
            }`}
          >
            Transaction Report
          </button>
          <button
            onClick={() => setReportTab('cashbook')}
            className={`py-1.5 rounded-lg font-semibold ${
              reportTab === 'cashbook' ? 'bg-white text-teal-900' : 'text-teal-100'
            }`}
          >
            Cashbook Report
          </button>
        </div>
      </header>

      <div className="p-4 space-y-4">
        {/* Period & Filter Controls */}
        <div className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-2.5">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'last_30', label: 'Last 30 Days' },
                { id: 'this_month', label: 'This Month' },
                { id: 'last_month', label: 'Last Month' },
                { id: 'custom', label: 'Custom' },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                onClick={() => setPeriod(p.id)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                  period === p.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {period === 'custom' && (
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
              />
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
              />
            </div>
          )}

          {reportTab === 'transactions' ? (
            <div className="grid grid-cols-2 gap-2">
              <select
                value={effectivePartyFilter}
                onChange={(e) => setPartyFilter(e.target.value)}
                className="px-2.5 py-2 border border-slate-300 rounded-lg text-xs bg-white"
              >
                <option value="all">All Parties</option>
                {activeBookParties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <select
                value={txTypeFilter}
                onChange={(e) => setTxTypeFilter(e.target.value as 'all' | 'gave' | 'got')}
                className="px-2.5 py-2 border border-slate-300 rounded-lg text-xs bg-white"
              >
                <option value="all">All Types</option>
                <option value="gave">Maine Diya</option>
                <option value="got">Maine Liya</option>
              </select>
            </div>
          ) : (
            <select
              value={cbTypeFilter}
              onChange={(e) => setCbTypeFilter(e.target.value as 'all' | 'in' | 'out' | 'expense')}
              className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-xs bg-white"
            >
              <option value="all">All Cashbook Types</option>
              <option value="in">Cash IN</option>
              <option value="out">Cash OUT</option>
              <option value="expense">Expenses (Kharcha)</option>
            </select>
          )}
        </div>

        {reportTab === 'transactions' ? (
          <>
            <div className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-2.5">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Collection Summary {selectedParty ? `(${selectedParty.name})` : ''} · {formatDateIN(dateRange.from)} - {formatDateIN(dateRange.to)}
              </h2>
              <div className="text-xl font-extrabold text-emerald-700">
                {showInitialLoading ? '...' : formatRupees(collectionStats.total)}
              </div>
              <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
                <div className="bg-slate-50 p-1.5 rounded-lg">
                  <div className="text-slate-500">Cash</div>
                  <div className="font-bold text-slate-900">{showInitialLoading ? '...' : formatRupees(collectionStats.cash)}</div>
                </div>
                <div className="bg-slate-50 p-1.5 rounded-lg">
                  <div className="text-slate-500">UPI</div>
                  <div className="font-bold text-slate-900">{showInitialLoading ? '...' : formatRupees(collectionStats.upi)}</div>
                </div>
                <div className="bg-slate-50 p-1.5 rounded-lg">
                  <div className="text-slate-500">Bank</div>
                  <div className="font-bold text-slate-900">{showInitialLoading ? '...' : formatRupees(collectionStats.bank)}</div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="bg-white p-3.5 rounded-xl border border-slate-200">
                <div className="text-xs text-slate-500">Total Principal</div>
                <div className="text-lg font-bold text-slate-900 mt-0.5">
                  {formatRupees(totalPrincipal)}
                </div>
              </div>
              <div className="bg-white p-3.5 rounded-xl border border-slate-200">
                <div className="flex items-center gap-1 text-xs text-amber-700">
                  <TrendingUp className="h-3.5 w-3.5" />
                  <span>Byaaj Accrued</span>
                </div>
                <div className="text-lg font-bold text-amber-700 mt-0.5">
                  {formatRupees(totalInterest)}
                </div>
              </div>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-2">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Overdue Ageing (Din)
              </h2>
              <div className="grid grid-cols-4 gap-2 text-center">
                {(
                  [
                    { label: '0-15d', val: ageing['0-15'] },
                    { label: '16-30d', val: ageing['16-30'] },
                    { label: '31-60d', val: ageing['31-60'] },
                    { label: '60+d', val: ageing['60+'] },
                  ] as const
                ).map((b) => (
                  <div key={b.label} className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                    <div className="text-[10px] text-slate-500 font-medium">{b.label}</div>
                    <div className="text-xs font-bold text-rose-600 mt-0.5">{formatRupees(b.val)}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Filtered Transactions ({filteredTransactions.length})
              </h2>
              {filteredTransactions.length === 0 ? (
                <div className="text-center py-6 text-xs text-slate-500 bg-white rounded-xl border border-slate-200">
                  Is filter mein koi entry nahi hai.
                </div>
              ) : (
                filteredTransactions.slice(0, 25).map((tx) => (
                  <div
                    key={tx.id}
                    className={`bg-white p-3 rounded-xl border border-slate-200 flex items-center justify-between text-xs ${
                      tx.isVoid ? 'opacity-50 line-through' : ''
                    }`}
                  >
                    <div>
                      <div className="font-bold text-slate-900">
                        {partyMap.get(tx.partyId)?.name ?? 'Unknown'}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {formatDateIN(tx.entryDate)}
                        {tx.createdAt ? ` • ${formatTimeIN(tx.createdAt)}` : ''}
                        {' • '}
                        {tx.direction === 'gave' ? 'Maine Diya' : 'Maine Liya'}
                        {tx.paymentMode ? ` (${tx.paymentMode.toUpperCase()})` : ''}
                      </div>
                    </div>
                    <div
                      className={`font-bold ${
                        tx.direction === 'gave' ? 'text-rose-600' : 'text-emerald-600'
                      }`}
                    >
                      {formatRupees(tx.amountPaise)}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="space-y-2">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Top Outstanding Customers
              </h2>
              {defaulters.slice(0, visibleDefaultersLimit).map(({ party, balance, trust }) => {
                const msg = buildReminderMessage({
                  language: party.messageLanguage ?? 'hinglish',
                  partyName: party.name,
                  balancePaise: balance.totalDuePaise,
                  upiId: effectiveUpiId,
                });
                return (
                  <div
                    key={party.id}
                    className="bg-white p-3.5 rounded-xl border border-slate-200 flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="flex items-center gap-1.5 font-semibold text-sm text-slate-900">
                        <span>{party.name}</span>
                        {balance.isOverdue && (
                          <AlertTriangle className="h-3.5 w-3.5 text-rose-600" />
                        )}
                      </div>
                      <div className="text-xs text-slate-500">
                        {party.phone} •{' '}
                        {trust.overdueDays > 0
                          ? `${trust.overdueDays}d overdue`
                          : balance.isOverdue
                          ? `${trust.pendingDays}d pending (Overdue)`
                          : 'On time'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <div className="text-right">
                        <div className="font-bold text-sm text-rose-600">
                          {formatRupees(balance.totalDuePaise)}
                        </div>
                        {balance.interestPaise > 0 && (
                          <div className="text-[11px] text-amber-700">
                            +{formatRupees(balance.interestPaise)} byaaj
                          </div>
                        )}
                      </div>
                      <a
                        href={buildWhatsAppUrl(party.phone, msg)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-2 bg-emerald-50 text-emerald-700 rounded-lg hover:bg-emerald-100"
                        title="Send WhatsApp Reminder"
                      >
                        <MessageCircle className="h-4 w-4" />
                      </a>
                    </div>
                  </div>
                );
              })}
              {defaulters.length > visibleDefaultersLimit && (
                <button
                  type="button"
                  onClick={() => setVisibleDefaultersLimit((n) => n + 25)}
                  className="w-full py-2.5 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl text-xs font-bold text-slate-700"
                >
                  Aur Customers Dikhayein (+{Math.min(25, defaulters.length - visibleDefaultersLimit)} • Baaki {defaulters.length - visibleDefaultersLimit})
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2">
              <div className="bg-white p-3 rounded-xl border border-slate-200">
                <div className="text-[10px] text-slate-500">Total IN</div>
                <div className="text-sm font-extrabold text-emerald-600 mt-0.5">
                  {formatRupees(cashbookTotals.totalIn)}
                </div>
              </div>
              <div className="bg-white p-3 rounded-xl border border-slate-200">
                <div className="text-[10px] text-slate-500">OUT + Kharcha</div>
                <div className="text-sm font-extrabold text-rose-600 mt-0.5">
                  {formatRupees(cashbookTotals.totalOut + cashbookTotals.totalExpense)}
                </div>
              </div>
              <div className="bg-white p-3 rounded-xl border border-slate-200">
                <div className="text-[10px] text-slate-500">Net</div>
                <div className="text-sm font-extrabold text-slate-900 mt-0.5">
                  {formatRupees(cashbookTotals.net)}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Cashbook Entries ({filteredCashbook.length})
              </h2>
              {filteredCashbook.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-500 bg-white rounded-xl border border-slate-200">
                  Is period mein koi cashbook entry nahi hai.
                </div>
              ) : (
                filteredCashbook.map((c) => (
                  <div
                    key={c.id}
                    className="bg-white p-3 rounded-xl border border-slate-200 flex items-center justify-between text-xs"
                  >
                    <div>
                      <div className="font-bold text-slate-900">
                        {c.kind.toUpperCase()} {c.category ? `• ${c.category}` : ''}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {formatDateIN(c.date)}
                        {c.createdAt ? ` • ${formatTimeIN(c.createdAt)}` : ''}
                        {' • '}
                        {c.mode.toUpperCase()}
                        {c.note ? ` • ${c.note}` : ''}
                      </div>
                    </div>
                    <div
                      className={`font-bold ${
                        c.kind === 'in' ? 'text-emerald-600' : 'text-rose-600'
                      }`}
                    >
                      {c.kind === 'in' ? '+' : '-'}{formatRupees(c.amountPaise)}
                    </div>
                  </div>
                ))
              )}
            </div>
          </>
        )}
        <div className="h-32 shrink-0" aria-hidden="true" />
      </div>

      <BottomNav />
    </div>
  );
}

export default function ReportsPage() {
  return (
    <Suspense fallback={<div className="p-6 text-center text-sm text-slate-500">Loading...</div>}>
      <ReportsContent />
    </Suspense>
  );
}
