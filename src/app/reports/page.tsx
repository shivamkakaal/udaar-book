'use client';

import { Suspense, useMemo, useState } from 'react';
import { Download, AlertTriangle, TrendingUp, MessageCircle } from 'lucide-react';
import { useUdhaarStore } from '@/store/useUdhaarStore';
import { formatRupees, buildWhatsAppUrl, todayIST } from '@/lib/format';
import { addDays } from '@/lib/interest/engine';
import { computeTrustScore } from '@/lib/trustScore';
import { BottomNav } from '@/components/BottomNav';

function ReportsContent() {
  const { parties, books, transactions, activeBookId, getPartyBalance } = useUdhaarStore();
  const book = books.find((b) => b.id === activeBookId) ?? books[0];
  const [range, setRange] = useState<'today' | 'week' | 'month'>('today');

  const collectionStats = useMemo(() => {
    const today = todayIST();
    const startDate =
      range === 'today' ? today : range === 'week' ? addDays(today, -7) : addDays(today, -30);
    let cash = 0;
    let upi = 0;
    let bank = 0;
    for (const tx of transactions) {
      if (tx.bookId !== activeBookId || tx.isVoid || tx.direction !== 'got') continue;
      if (tx.entryDate < startDate || tx.entryDate > today) continue;
      if (tx.paymentMode === 'upi') upi += tx.amountPaise;
      else if (tx.paymentMode === 'bank') bank += tx.amountPaise;
      else cash += tx.amountPaise;
    }
    return { total: cash + upi + bank, cash, upi, bank };
  }, [transactions, activeBookId, range]);

  const bookParties = useMemo(
    () => parties.filter((p) => p.bookId === activeBookId && p.type === 'customer'),
    [parties, activeBookId]
  );

  const defaulters = useMemo(() => {
    return bookParties
      .map((p) => {
        const balance = getPartyBalance(p.id);
        const trust = computeTrustScore(p, transactions, balance);
        return { party: p, balance, trust };
      })
      .filter((x) => x.balance.totalDuePaise > 0)
      .sort((a, b) => b.balance.totalDuePaise - a.balance.totalDuePaise);
  }, [bookParties, getPartyBalance, transactions]);

  const ageing = useMemo(() => {
    const buckets = { '1-15': 0, '16-30': 0, '31-60': 0, '60+': 0 };
    for (const d of defaulters) {
      if (d.trust.ageingBucket !== 'current') {
        buckets[d.trust.ageingBucket] += d.balance.totalDuePaise;
      }
    }
    return buckets;
  }, [defaulters]);

  const totalPrincipal = defaulters.reduce((s, d) => s + d.balance.principalPaise, 0);
  const totalInterest = defaulters.reduce((s, d) => s + d.balance.interestPaise, 0);

  const handleExportCsv = () => {
    const partyMap = new Map(parties.map((p) => [p.id, p]));
    const rows = [
      ['Date', 'Party', 'Phone', 'Type', 'Amount (Rs)', 'Mode', 'Note', 'Status'],
      ...transactions
        .filter((t) => t.bookId === activeBookId)
        .map((t) => {
          const p = partyMap.get(t.partyId);
          return [
            t.entryDate,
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
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `udhaar-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-slate-50 pb-24">
      <header className="bg-teal-700 text-white px-4 py-4 flex items-center justify-between">
        <div>
          <h1 className="text-base font-bold">Reports & Export</h1>
          <p className="text-xs text-teal-100">Top defaulters & interest summary</p>
        </div>
        <button
          onClick={handleExportCsv}
          className="flex items-center gap-1.5 bg-teal-800 hover:bg-teal-900 px-3 py-1.5 rounded-lg text-xs font-semibold"
        >
          <Download className="h-3.5 w-3.5" />
          CSV Export
        </button>
      </header>

      <div className="p-4 space-y-4">
        <div className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Collection Report
            </h2>
            <div className="flex gap-1">
              {(
                [
                  { id: 'today', label: 'Aaj' },
                  { id: 'week', label: '7 Din' },
                  { id: 'month', label: '30 Din' },
                ] as const
              ).map((r) => (
                <button
                  key={r.id}
                  onClick={() => setRange(r.id)}
                  className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                    range === r.id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>
          <div className="text-xl font-extrabold text-emerald-700">
            {formatRupees(collectionStats.total)}
          </div>
          <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
            <div className="bg-slate-50 p-1.5 rounded-lg">
              <div className="text-slate-500">Cash</div>
              <div className="font-bold text-slate-900">{formatRupees(collectionStats.cash)}</div>
            </div>
            <div className="bg-slate-50 p-1.5 rounded-lg">
              <div className="text-slate-500">UPI</div>
              <div className="font-bold text-slate-900">{formatRupees(collectionStats.upi)}</div>
            </div>
            <div className="bg-slate-50 p-1.5 rounded-lg">
              <div className="text-slate-500">Bank</div>
              <div className="font-bold text-slate-900">{formatRupees(collectionStats.bank)}</div>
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
                { label: '1-15d', val: ageing['1-15'] },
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
            Top Outstanding Customers
          </h2>
          {defaulters.map(({ party, balance, trust }) => {
            const hasInterest =
              (party.interestOverride?.interestEnabled ?? book.defaultPolicy.interestEnabled) &&
              balance.interestPaise > 0;
            const msg = hasInterest
              ? `Namaste ${party.name} ji, ${book.shopName} par aapka kul udhaar ${formatRupees(balance.totalDuePaise)} (Principal: ${formatRupees(balance.principalPaise)}, Byaaj: ${formatRupees(balance.interestPaise)}) baaki hai. Kripya jald bhugtan karein.`
              : `Namaste ${party.name} ji, ${book.shopName} par aapki payment (${formatRupees(balance.totalDuePaise)}) late/pending hai. Kripya jald bhugtan karein.`;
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
                    {party.phone} • {trust.overdueDays > 0 ? `${trust.overdueDays}d overdue` : 'On time'}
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
        </div>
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
