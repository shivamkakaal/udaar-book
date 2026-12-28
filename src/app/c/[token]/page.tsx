'use client';

import { Suspense } from 'react';
import { useParams } from 'next/navigation';
import { IndianRupee, ShieldCheck, Calendar, Store } from 'lucide-react';
import { useUdhaarStore } from '@/store/useUdhaarStore';
import { formatRupees, formatDateIN, formatTimeIN, buildUpiDeepLink, resolveUpiId, SHOP_DISPLAY_NAME } from '@/lib/format';

function CustomerPublicViewContent() {
  const { token } = useParams<{ token: string }>();
  const { parties, books, transactions, getPartyBalance } = useUdhaarStore();

  const party = parties.find((p) => p.publicToken === token);
  const book = books.find((b) => b.id === party?.bookId) ?? books[0];

  if (!party) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 text-center bg-slate-50">
        <div className="bg-white p-6 rounded-2xl border border-slate-200 max-w-sm w-full">
          <h1 className="font-bold text-slate-900 mb-2">Link Invalid ya Expired</h1>
          <p className="text-xs text-slate-500">
            Kripya dukaan se naya hisaab link maangein.
          </p>
        </div>
      </div>
    );
  }

  const balance = getPartyBalance(party.id);
  const txs = transactions
    .filter((t) => t.partyId === party.id && !t.isVoid)
    .sort((a, b) => b.entryDate.localeCompare(a.entryDate));

  const upiLink = buildUpiDeepLink({
    upiId: resolveUpiId(book.upiId),
    shopName: SHOP_DISPLAY_NAME,
    amountPaise: balance.totalDuePaise,
    note: `Udhaar - ${party.name}`,
  });

  return (
    <div className="min-h-screen bg-slate-50 pb-10">
      <header className="bg-teal-700 text-white px-4 pt-5 pb-6 rounded-b-2xl">
        <div className="flex items-center gap-2 text-teal-100 text-xs mb-1">
          <Store className="h-3.5 w-3.5" />
          <span>{SHOP_DISPLAY_NAME}</span>
        </div>
        <h1 className="text-lg font-bold">Namaste {party.name} ji</h1>
        <p className="text-xs text-teal-100 mt-0.5">Aapka Udhaar Hisaab</p>

        <div className="mt-4 bg-white text-slate-900 rounded-xl p-4 shadow-sm">
          <div className="text-xs text-slate-500 font-medium">Kul Baaki Rashi</div>
          <div className="text-3xl font-bold text-rose-600 mt-0.5">
            {formatRupees(balance.totalDuePaise)}
          </div>
          <div className="flex items-center gap-4 mt-2 text-xs text-slate-600">
            <span>Principal: {formatRupees(balance.principalPaise)}</span>
            <span>Byaaj: {formatRupees(balance.interestPaise)}</span>
          </div>

          {balance.nextDueDate && balance.totalDuePaise > 0 && (
            <div className="mt-2.5 flex items-center gap-1.5 text-xs text-slate-600">
              <Calendar className="h-3.5 w-3.5 text-teal-700" />
              <span>Antim Tareekh: {formatDateIN(balance.nextDueDate)}</span>
            </div>
          )}

          {balance.totalDuePaise > 0 && (
            <a
              href={upiLink}
              className="mt-4 w-full flex items-center justify-center gap-2 bg-teal-700 hover:bg-teal-800 text-white py-3 rounded-xl font-bold text-sm shadow-sm"
            >
              <IndianRupee className="h-4 w-4" />
              Pay via UPI ({formatRupees(balance.totalDuePaise)})
            </a>
          )}
        </div>
      </header>

      <div className="px-4 pt-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Transactions ({txs.length})
          </h2>
          <span className="inline-flex items-center gap-1 text-[11px] text-teal-700 font-medium">
            <ShieldCheck className="h-3.5 w-3.5" />
            Verified Ledger
          </span>
        </div>

        {txs.map((tx) => (
          <div
            key={tx.id}
            className="bg-white p-3.5 rounded-xl border border-slate-200 flex items-center justify-between"
          >
            <div>
              <div className="text-xs font-semibold text-slate-800">
                {tx.direction === 'gave' ? 'Udhaar Liya' : 'Payment Diya'}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {formatDateIN(tx.entryDate)}
                {tx.createdAt ? ` • ${formatTimeIN(tx.createdAt)}` : ''}
                {tx.note ? ` • ${tx.note}` : ''}
              </div>
            </div>
            <div
              className={`font-bold text-sm ${
                tx.direction === 'gave' ? 'text-rose-600' : 'text-emerald-600'
              }`}
            >
              {formatRupees(tx.amountPaise)}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function CustomerPublicViewPage() {
  return (
    <Suspense fallback={<div className="p-6 text-center text-sm text-slate-500">Loading...</div>}>
      <CustomerPublicViewContent />
    </Suspense>
  );
}
