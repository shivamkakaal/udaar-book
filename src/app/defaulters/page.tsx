'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Phone, MessageCircle, AlertTriangle, Clock, CalendarCheck } from 'lucide-react';
import {
  useUdhaarStore,
  Transaction,
  Adjustment,
  computePartyBalanceFromData,
} from '@/store/useUdhaarStore';
import { formatRupees, formatDateIN, buildWhatsAppUrl, buildReminderMessage, todayIST, resolveUpiId } from '@/lib/format';
import { addDays } from '@/lib/interest/engine';
import { computeTrustScore } from '@/lib/trustScore';
import { BottomNav } from '@/components/BottomNav';
import { PromiseDateInput } from '@/components/PromiseDateInput';

type BucketFilter = 'all' | '0-15' | '16-30' | '31-60' | '60+';

function DefaultersContent() {
  const { parties, transactions, adjustments, books, activeBookId, logReminder, setPromiseDate, hydrateFromServer } = useUdhaarStore();
  useEffect(() => {
    hydrateFromServer();
  }, [hydrateFromServer]);
  const [sortBy, setSortBy] = useState<'oldest_pending' | 'highest_amount' | 'no_payment_days'>('oldest_pending');
  const [bucketFilter, setBucketFilter] = useState<BucketFilter>('all');

  const activeBook = books.find((b) => b.id === activeBookId) ?? books[0];
  const effectiveUpiId = resolveUpiId(activeBook?.upiId);

  const allPendingCustomers = useMemo(() => {
    const today = todayIST();
    const txsByParty = new Map<string, Transaction[]>();
    for (const t of transactions) {
      if (t.bookId !== activeBookId || t.isVoid || t.archivedFromUi) continue;
      let arr = txsByParty.get(t.partyId);
      if (!arr) {
        arr = [];
        txsByParty.set(t.partyId, arr);
      }
      arr.push(t);
    }
    const adjByParty = new Map<string, Adjustment[]>();
    for (const a of adjustments) {
      if (a.bookId !== activeBookId) continue;
      let arr = adjByParty.get(a.partyId);
      if (!arr) {
        arr = [];
        adjByParty.set(a.partyId, arr);
      }
      arr.push(a);
    }
    return parties
      .filter((p) => p.bookId === activeBookId && !p.isArchived && !p.isDeleted && p.type === 'customer')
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
      .filter((x) => x.balance.totalDuePaise > 0);
  }, [parties, transactions, adjustments, activeBookId, activeBook.defaultPolicy]);

  const cashFlowStats = useMemo(() => {
    const today = todayIST();
    const weekAgo = addDays(today, -7);
    const partyMap = new Map(parties.map((p) => [p.id, p]));
    let weeklyCollected = 0;
    for (const tx of transactions) {
      if (tx.bookId !== activeBookId || tx.isVoid || tx.archivedFromUi) continue;
      const party = partyMap.get(tx.partyId);
      if (party?.type !== 'customer') continue;
      if (tx.direction === 'got' && tx.entryDate >= weekAgo && tx.entryDate <= today) {
        weeklyCollected += tx.amountPaise;
      }
    }

    const ageing = { '0-15': 0, '16-30': 0, '31-60': 0, '60+': 0 };
    const promiseToday: typeof allPendingCustomers = [];
    const collectionToday: typeof allPendingCustomers = [];
    let totalPending = 0;

    for (const item of allPendingCustomers) {
      totalPending += item.balance.totalDuePaise;
      ageing['0-15'] += item.trust.ageingByEntry['0-15'];
      ageing['16-30'] += item.trust.ageingByEntry['16-30'];
      ageing['31-60'] += item.trust.ageingByEntry['31-60'];
      ageing['60+'] += item.trust.ageingByEntry['60+'];

      if (item.party.promiseDate === today) {
        promiseToday.push(item);
      }
      if (item.balance.isOverdue || item.party.dueDate === today || item.party.promiseDate === today) {
        collectionToday.push(item);
      }
    }

    return { weeklyCollected, totalPending, ageing, promiseToday, collectionToday };
  }, [parties, transactions, activeBookId, allPendingCustomers]);

  const defaulters = useMemo(() => {
    const filtered = allPendingCustomers.filter(({ trust }) => {
      if (trust.pendingDays <= 0) return false;
      if (bucketFilter === 'all') return true;
      return trust.ageingByEntry[bucketFilter] > 0;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'highest_amount') {
        return b.balance.totalDuePaise - a.balance.totalDuePaise;
      }
      if (sortBy === 'no_payment_days') {
        return (b.trust.daysSinceLastPayment ?? 0) - (a.trust.daysSinceLastPayment ?? 0);
      }
      const pendingDiff = b.trust.pendingDays - a.trust.pendingDays;
      if (pendingDiff !== 0) return pendingDiff;
      return b.trust.overdueDays - a.trust.overdueDays;
    });
  }, [allPendingCustomers, sortBy, bucketFilter]);

  return (
    <div className="min-h-screen bg-slate-50 pb-44">
      <header className="bg-rose-700 text-white px-4 pt-4 pb-5 rounded-b-2xl shadow-sm">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h1 className="text-base font-bold">Defaulter & Cash Flow</h1>
            <p className="text-xs text-rose-100">
              {activeBook?.name} • {allPendingCustomers.length} pending parties
            </p>
          </div>
          <div className="text-right">
            <div className="text-[10px] text-rose-100">Kul Fansa Hua</div>
            <div className="text-base font-extrabold">{formatRupees(cashFlowStats.totalPending)}</div>
          </div>
        </div>

        {/* Cash Flow Weekly vs Pending */}
        <div className="grid grid-cols-2 gap-2 mb-3">
          <div className="bg-white/10 border border-white/15 rounded-xl p-2.5">
            <div className="text-[10px] text-rose-100 font-medium">Is Hafte Aaya (7 Din)</div>
            <div className="text-base font-extrabold text-emerald-200 mt-0.5">
              {formatRupees(cashFlowStats.weeklyCollected)}
            </div>
          </div>
          <div className="bg-white/10 border border-white/15 rounded-xl p-2.5">
            <div className="text-[10px] text-rose-100 font-medium">Aaj Wasooli</div>
            <div className="text-base font-extrabold text-amber-200 mt-0.5">
              {cashFlowStats.collectionToday.length} parties
            </div>
          </div>
        </div>

        {/* Sort Controls */}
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

      <div className="p-4 space-y-3">
        {/* Ageing Breakdown */}
        <div className="bg-white border border-slate-200 rounded-2xl p-3.5 space-y-2 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Ageing (Kahan Kitna Fansa Hai)
            </span>
            {bucketFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setBucketFilter('all')}
                className="text-[11px] font-semibold text-teal-700 underline"
              >
                Show All
              </button>
            )}
          </div>
          <div className="grid grid-cols-4 gap-1.5 text-center">
            {(
              [
                { id: '0-15', label: '0-15d', val: cashFlowStats.ageing['0-15'], cls: 'text-slate-800' },
                { id: '16-30', label: '16-30d', val: cashFlowStats.ageing['16-30'], cls: 'text-amber-700' },
                { id: '31-60', label: '31-60d', val: cashFlowStats.ageing['31-60'], cls: 'text-orange-700' },
                { id: '60+', label: '60+d', val: cashFlowStats.ageing['60+'], cls: 'text-rose-700' },
              ] as const
            ).map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => setBucketFilter(bucketFilter === b.id ? 'all' : b.id)}
                className={`rounded-lg p-2 border transition-colors ${
                  bucketFilter === b.id
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 border-slate-100 hover:border-slate-300'
                }`}
              >
                <div className={`text-[10px] font-medium ${bucketFilter === b.id ? 'text-slate-200' : 'text-slate-500'}`}>
                  {b.label}
                </div>
                <div className={`text-[11px] font-extrabold mt-0.5 truncate ${bucketFilter === b.id ? 'text-white' : b.cls}`}>
                  {formatRupees(b.val)}
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Promise Date Today ("Aaj Vaada Kiya Tha") */}
        {cashFlowStats.promiseToday.length > 0 && (
          <div className="bg-indigo-50 border border-indigo-200 rounded-2xl p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-900">
              <CalendarCheck className="h-4 w-4 text-indigo-700" />
              <span>Aaj Vaada Kiya Tha ({cashFlowStats.promiseToday.length})</span>
            </div>
            {cashFlowStats.promiseToday.map(({ party, balance }) => {
              const msg = buildReminderMessage({
                language: party.messageLanguage ?? 'hinglish',
                partyName: party.name,
                balancePaise: balance.totalDuePaise,
                upiId: effectiveUpiId,
              });
              return (
                <div
                  key={party.id}
                  className="flex items-center justify-between bg-white px-2.5 py-2 rounded-xl border border-indigo-100"
                >
                  <Link href={`/party/${party.id}`} className="min-w-0 pr-2 flex-1">
                    <div className="text-xs font-bold text-slate-900 truncate">{party.name}</div>
                    <div className="text-[10px] text-indigo-700 font-medium">
                      Promise Aaj • {formatRupees(balance.totalDuePaise)}
                    </div>
                  </Link>
                  {party.phone && (
                    <div className="flex items-center gap-1 shrink-0">
                      <a href={`tel:${party.phone}`} className="p-1.5 bg-slate-100 text-slate-700 rounded-lg">
                        <Phone className="h-3.5 w-3.5" />
                      </a>
                      <a
                        href={buildWhatsAppUrl(party.phone, msg)}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => logReminder(activeBookId, party.id, party.name, 'whatsapp')}
                        className="p-1.5 bg-emerald-100 text-emerald-700 rounded-lg"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Aaj Wasooli (Due / Promise / Overdue) */}
        {cashFlowStats.collectionToday.length > 0 && (
          <div className="bg-amber-50/80 border border-amber-200 rounded-2xl p-3 space-y-2">
            <div className="text-xs font-bold text-amber-900">
              Aaj Wasooli Queue ({cashFlowStats.collectionToday.length})
            </div>
            <div className="space-y-1.5">
              {cashFlowStats.collectionToday.slice(0, 5).map(({ party, balance, trust }) => {
                const msg = buildReminderMessage({
                  language: party.messageLanguage ?? 'hinglish',
                  partyName: party.name,
                  balancePaise: balance.totalDuePaise,
                  upiId: effectiveUpiId,
                });
                return (
                  <div
                    key={party.id}
                    className="flex items-center justify-between bg-white px-2.5 py-2 rounded-xl border border-amber-100"
                  >
                    <Link href={`/party/${party.id}`} className="min-w-0 pr-2 flex-1">
                      <div className="text-xs font-bold text-slate-900 truncate">{party.name}</div>
                      <div className="text-[10px] text-rose-600 font-medium">
                        {formatRupees(balance.totalDuePaise)} •{' '}
                        {trust.overdueDays > 0
                          ? `${trust.overdueDays}d overdue`
                          : trust.pendingDays >= 16
                          ? `${trust.pendingDays}d pending (Overdue)`
                          : 'Due / Promise aaj'}
                      </div>
                    </Link>
                    {party.phone && (
                      <div className="flex items-center gap-1 shrink-0">
                        <a href={`tel:${party.phone}`} className="p-1.5 bg-slate-100 text-slate-700 rounded-lg">
                          <Phone className="h-3.5 w-3.5" />
                        </a>
                        <a
                          href={buildWhatsAppUrl(party.phone, msg)}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => logReminder(activeBookId, party.id, party.name, 'whatsapp')}
                          className="p-1.5 bg-emerald-100 text-emerald-700 rounded-lg"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                        </a>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Defaulter List */}
        <div className="space-y-2">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Defaulter List ({defaulters.length})
          </div>
          {defaulters.length === 0 ? (
            <div className="text-center py-12 bg-white rounded-2xl border border-slate-200 text-sm text-slate-500">
              Sab clear hai! Is filter mein koi pending customer nahi hai.
            </div>
          ) : (
            defaulters.map(({ party, balance, trust }) => {
              const msg = buildReminderMessage({
                language: party.messageLanguage ?? 'hinglish',
                partyName: party.name,
                balancePaise: balance.totalDuePaise,
                upiId: effectiveUpiId,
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
                  className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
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
                          {trust.pendingDays} din pending
                          {trust.overdueDays > 0 ? ` (${trust.overdueDays}d overdue)` : ''}
                        </span>
                        {trust.daysSinceLastPayment !== null && (
                          <span className="text-slate-500">
                            • {trust.daysSinceLastPayment}d se payment nahi
                          </span>
                        )}
                      </div>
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

                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px]">
                    <span
                      className={`font-semibold ${
                        party.promiseDate ? 'text-indigo-700' : 'text-slate-400'
                      }`}
                    >
                      Promise:{' '}
                      {party.promiseDate ? formatDateIN(party.promiseDate) : 'Set nahi'}
                    </span>
                    <PromiseDateInput
                      value={party.promiseDate || ''}
                      onSave={(next) => setPromiseDate(party.id, next)}
                      ariaLabel={`Promise date for ${party.name}`}
                      className="border border-slate-200 rounded px-1.5 py-0.5 text-[11px] bg-slate-50 text-slate-700"
                    />
                  </div>
                </div>
              );
            })
          )}
        </div>
        <div className="h-32 shrink-0" aria-hidden="true" />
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
