'use client';

import { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Phone, MessageCircle, AlertTriangle, Clock } from 'lucide-react';
import { useUdhaarStore } from '@/store/useUdhaarStore';
import { formatRupees, formatDateIN, buildWhatsAppUrl, buildReminderMessage } from '@/lib/format';
import { computeTrustScore } from '@/lib/trustScore';
import { BottomNav } from '@/components/BottomNav';

function DefaultersContent() {
  const { parties, transactions, activeBookId, getPartyBalance, logReminder } = useUdhaarStore();
  const [sortBy, setSortBy] = useState<'oldest_pending' | 'highest_amount' | 'no_payment_days'>('oldest_pending');

  const defaulters = useMemo(() => {
    const list = parties
      .filter((p) => p.bookId === activeBookId && !p.isArchived && p.type === 'customer')
      .map((p) => {
        const balance = getPartyBalance(p.id);
        const trust = computeTrustScore(p, transactions, balance);
        return { party: p, balance, trust };
      })
      .filter((x) => x.balance.totalDuePaise > 0);

    return [...list].sort((a, b) => {
      if (sortBy === 'highest_amount') {
        return b.balance.totalDuePaise - a.balance.totalDuePaise;
      }
      if (sortBy === 'no_payment_days') {
        return (b.trust.daysSinceLastPayment ?? 0) - (a.trust.daysSinceLastPayment ?? 0);
      }
      // oldest_pending: prioritize longest overdue days, then longest pending days
      const overdueDiff = b.trust.overdueDays - a.trust.overdueDays;
      if (overdueDiff !== 0) return overdueDiff;
      return b.trust.pendingDays - a.trust.pendingDays;
    });
  }, [parties, activeBookId, getPartyBalance, transactions, sortBy]);

  const totalPending = defaulters.reduce((s, d) => s + d.balance.totalDuePaise, 0);

  return (
    <div className="min-h-screen bg-slate-50 pb-24">
      <header className="bg-rose-700 text-white px-4 pt-4 pb-5 rounded-b-2xl shadow-sm">
        <div className="flex items-center gap-2.5 mb-3">
          <Link href="/" className="p-1.5 -ml-1.5 rounded-lg hover:bg-rose-600">
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div>
            <h1 className="text-base font-bold">Defaulter & Pending List</h1>
            <p className="text-xs text-rose-100">
              {defaulters.length} parties • Kul baaki {formatRupees(totalPending)}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1.5 text-[11px]">
          {(
            [
              { id: 'oldest_pending', label: 'Sabse Purana' },
              { id: 'highest_amount', label: 'Sabse Zyada ₹' },
              { id: 'no_payment_days', label: 'No Payment Days' },
            ] as const
          ).map((s) => (
            <button
              key={s.id}
              onClick={() => setSortBy(s.id)}
              className={`py-1.5 px-2 rounded-lg font-semibold transition-colors ${
                sortBy === s.id
                  ? 'bg-white text-rose-800'
                  : 'bg-rose-800/60 text-rose-100'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </header>

      <div className="p-4 space-y-2.5">
        {defaulters.length === 0 ? (
          <div className="text-center py-12 bg-white rounded-2xl border border-slate-200 text-sm text-slate-500">
            Sab clear hai! Koi pending customer nahi hai.
          </div>
        ) : (
          defaulters.map(({ party, balance, trust }) => {
            const msg = buildReminderMessage({
              language: party.messageLanguage ?? 'hinglish',
              partyName: party.name,
              balancePaise: balance.totalDuePaise,
            });
            const dotColor =
              trust.signalColor === 'green'
                ? 'bg-emerald-500'
                : trust.signalColor === 'yellow'
                ? 'bg-amber-500'
                : 'bg-rose-600';

            return (
              <div
                key={party.id}
                className="bg-white p-3.5 rounded-xl border border-slate-200 flex items-center justify-between gap-2"
              >
                <Link href={`/party/${party.id}`} className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${dotColor}`} />
                    <span className="font-bold text-sm text-slate-900 truncate">
                      {party.name}
                    </span>
                    {balance.isOverdue && (
                      <AlertTriangle className="h-3.5 w-3.5 text-rose-600 shrink-0" />
                    )}
                  </div>
                  <div className="text-[11px] text-slate-600 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="inline-flex items-center gap-0.5 font-semibold text-rose-700">
                      <Clock className="h-3 w-3" />
                      {trust.overdueDays > 0
                        ? `${trust.overdueDays} din overdue`
                        : `${trust.pendingDays} din pending`}
                    </span>
                    {trust.daysSinceLastPayment !== null && (
                      <span className="text-slate-500">
                        • {trust.daysSinceLastPayment}d se payment nahi
                      </span>
                    )}
                  </div>
                  {party.promiseDate && (
                    <div className="text-[10px] text-indigo-700 font-semibold mt-0.5">
                      Promise: {formatDateIN(party.promiseDate)}
                    </div>
                  )}
                </Link>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="text-right">
                    <div className="font-extrabold text-sm text-rose-600">
                      {formatRupees(balance.totalDuePaise)}
                    </div>
                    {balance.interestPaise > 0 && (
                      <div className="text-[10px] text-amber-700 font-medium">
                        +{formatRupees(balance.interestPaise)} byaaj
                      </div>
                    )}
                  </div>
                  {party.phone && (
                    <div className="flex items-center gap-1">
                      <a
                        href={`tel:${party.phone}`}
                        className="p-2 bg-slate-100 text-slate-700 rounded-lg hover:bg-slate-200"
                        title="Call"
                      >
                        <Phone className="h-3.5 w-3.5" />
                      </a>
                      <a
                        href={buildWhatsAppUrl(party.phone, msg)}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => logReminder(activeBookId, party.id, party.name, 'whatsapp', 'reminder')}
                        className="p-2 bg-emerald-50 text-emerald-700 rounded-lg hover:bg-emerald-100"
                        title="WhatsApp Reminder"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      <BottomNav />
    </div>
  );
}

export default function DefaultersPage() {
  return (
    <Suspense fallback={<div className="p-6 text-center text-sm text-slate-500">Loading...</div>}>
      <DefaultersContent />
    </Suspense>
  );
}
