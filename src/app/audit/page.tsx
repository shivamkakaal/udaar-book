'use client';

import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ShieldCheck, Trash2, RotateCcw } from 'lucide-react';
import { useUdhaarStore } from '@/store/useUdhaarStore';
import { formatRupees, formatDateIN } from '@/lib/format';
import { BottomNav } from '@/components/BottomNav';

function AuditContent() {
  const searchParams = useSearchParams();
  const {
    auditLogs,
    parties,
    transactions,
    activeBookId,
    restoreParty,
    purgeParty,
    restoreTransaction,
    purgeTransaction,
  } = useUdhaarStore();

  const [selectedTab, setSelectedTab] = useState<'audit' | 'recycle' | null>(null);
  const queryTab = searchParams.get('tab') === 'recycle' ? 'recycle' : 'audit';
  const tab = selectedTab ?? queryTab;

  const logs = auditLogs.filter((l) => l.bookId === activeBookId);
  const deletedParties = parties.filter((p) => p.bookId === activeBookId && p.isArchived);
  const deletedTxs = transactions.filter(
    (t) => t.bookId === activeBookId && (t.isVoid || t.archivedFromUi)
  );
  const partyMap = new Map(parties.map((p) => [p.id, p]));
  const recycleCount = deletedParties.length + deletedTxs.length;

  return (
    <div className="min-h-screen bg-slate-50 pb-24">
      <header className="bg-teal-700 text-white px-4 py-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-teal-200" />
            <h1 className="text-base font-bold">Audit & Recycle Bin</h1>
          </div>
          <div className="flex gap-1 bg-teal-800/70 p-0.5 rounded-lg text-xs">
            <button
              onClick={() => setSelectedTab('audit')}
              className={`px-2.5 py-1 rounded-md font-semibold ${
                tab === 'audit' ? 'bg-white text-teal-900' : 'text-teal-100'
              }`}
            >
              Audit Log
            </button>
            <button
              onClick={() => setSelectedTab('recycle')}
              className={`px-2.5 py-1 rounded-md font-semibold ${
                tab === 'recycle' ? 'bg-white text-teal-900' : 'text-teal-100'
              }`}
            >
              Recycle Bin ({recycleCount})
            </button>
          </div>
        </div>
        <p className="text-xs text-teal-100 mt-1">
          {tab === 'audit'
            ? 'Zero silent edits — har badlaav ka record'
            : 'Delete ki gayi party aur entry yahan se wapas layein'}
        </p>
      </header>

      <div className="p-4 space-y-2.5">
        {tab === 'audit' ? (
          logs.length === 0 ? (
            <div className="text-center py-10 text-xs text-slate-500 bg-white rounded-xl border border-slate-200">
              Abhi koi audit log nahi hai.
            </div>
          ) : (
            logs.map((log) => (
              <div
                key={log.id}
                className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-1"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                    {log.action}
                  </span>
                  <span className="text-[11px] text-slate-400">
                    {new Date(log.createdAt).toLocaleString('en-IN')}
                  </span>
                </div>
                <p className="text-xs text-slate-800">{log.details}</p>
                <p className="text-[11px] text-slate-500">By: {log.actorName}</p>
              </div>
            ))
          )
        ) : (
          <>
            {recycleCount === 0 && (
              <div className="text-center py-10 text-xs text-slate-500 bg-white rounded-xl border border-slate-200">
                Recycle Bin khali hai.
              </div>
            )}

            {deletedParties.length > 0 && (
              <div className="space-y-2">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Deleted / Archived Parties ({deletedParties.length})
                </h2>
                {deletedParties.map((p) => (
                  <div
                    key={p.id}
                    className="bg-white p-3.5 rounded-xl border border-slate-200 flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="text-sm font-bold text-slate-900">{p.name}</div>
                      <div className="text-xs text-slate-500">
                        {p.phone} • {p.type}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => restoreParty(p.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-50 text-emerald-700 rounded-lg text-xs font-semibold hover:bg-emerald-100"
                      >
                        <RotateCcw className="h-3.5 w-3.5" /> Restore
                      </button>
                      <button
                        onClick={() => purgeParty(p.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-600"
                        title="Remove permanently from app"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {deletedTxs.length > 0 && (
              <div className="space-y-2 pt-2">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Deleted / Voided Entries ({deletedTxs.length})
                </h2>
                {deletedTxs.map((tx) => {
                  const party = partyMap.get(tx.partyId);
                  return (
                    <div
                      key={tx.id}
                      className="bg-white p-3.5 rounded-xl border border-slate-200 flex items-center justify-between gap-2"
                    >
                      <div>
                        <div className="text-xs font-bold text-slate-900">
                          {party?.name ?? 'Unknown'} • {formatRupees(tx.amountPaise)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {tx.direction === 'gave' ? 'Maine Diya' : 'Maine Liya'} • {formatDateIN(tx.entryDate)}
                        </div>
                        {tx.voidReason && tx.voidReason !== 'ARCHIVED_FROM_UI' && (
                          <div className="text-[10px] text-rose-600">Reason: {tx.voidReason}</div>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => restoreTransaction(tx.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-50 text-emerald-700 rounded-lg text-xs font-semibold hover:bg-emerald-100"
                        >
                          <RotateCcw className="h-3.5 w-3.5" /> Restore
                        </button>
                        <button
                          onClick={() => purgeTransaction(tx.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-600"
                          title="Remove permanently from app"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      <BottomNav />
    </div>
  );
}

export default function AuditPage() {
  return (
    <Suspense fallback={<div className="p-6 text-center text-sm text-slate-500">Loading...</div>}>
      <AuditContent />
    </Suspense>
  );
}
