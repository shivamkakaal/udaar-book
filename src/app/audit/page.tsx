'use client';

import { Suspense, useState, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { ShieldCheck, Trash2, RotateCcw, AlertTriangle } from 'lucide-react';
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
    setModalOpen,
    hydrateFromServer,
  } = useUdhaarStore();

  useEffect(() => {
    hydrateFromServer();
  }, [hydrateFromServer]);

  const [selectedTab, setSelectedTab] = useState<'audit' | 'recycle' | null>(null);
  const [confirmPurge, setConfirmPurge] = useState<{
    kind: 'party' | 'tx';
    id: string;
    label: string;
  } | null>(null);
  useEffect(() => {
    setModalOpen(Boolean(confirmPurge));
    return () => setModalOpen(false);
  }, [confirmPurge, setModalOpen]);
  const queryTab = searchParams.get('tab') === 'recycle' ? 'recycle' : 'audit';
  const tab = selectedTab ?? queryTab;

  const logs = auditLogs.filter((l) => l.bookId === activeBookId);
  const deletedParties = parties.filter((p) => p.bookId === activeBookId && Boolean(p.isDeleted));
  const deletedTxs = transactions.filter(
    (t) => t.bookId === activeBookId && (t.isVoid || t.archivedFromUi)
  );
  const partyMap = new Map(parties.map((p) => [p.id, p]));
  const recycleCount = deletedParties.length + deletedTxs.length;

  return (
    <div className="min-h-screen bg-slate-50 pb-44">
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
                  Deleted Parties ({deletedParties.length})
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
                        onClick={() =>
                          setConfirmPurge({
                            kind: 'party',
                            id: p.id,
                            label: p.name,
                          })
                        }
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
                  const cleanReason = tx.voidReason?.startsWith('ARCHIVED_VOID::')
                    ? tx.voidReason.slice('ARCHIVED_VOID::'.length).trim()
                    : tx.voidReason && tx.voidReason !== 'ARCHIVED_FROM_UI'
                    ? tx.voidReason
                    : '';
                  return (
                    <div
                      key={tx.id}
                      className="bg-white p-3.5 rounded-xl border border-slate-200 flex items-center justify-between gap-2"
                    >
                      <div>
                        <div className="text-xs font-bold text-slate-900">
                          {party?.name ?? 'Unknown'} • {formatRupees(tx.amountPaise)}{' '}
                          <span className="text-[10px] font-semibold text-slate-500">
                            ({tx.archivedFromUi ? 'Deleted' : 'Voided'})
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {tx.direction === 'gave' ? 'Maine Diya' : 'Maine Liya'} • {formatDateIN(tx.entryDate)}
                        </div>
                        {cleanReason && (
                          <div className="text-[10px] text-rose-600">Reason: {cleanReason}</div>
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
                          onClick={() =>
                            setConfirmPurge({
                              kind: 'tx',
                              id: tx.id,
                              label: `${party?.name ?? 'Entry'} • ${formatRupees(tx.amountPaise)}`,
                            })
                          }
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
        <div className="h-32 shrink-0" aria-hidden="true" />
      </div>

      {confirmPurge && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md bg-white rounded-2xl p-5 shadow-xl space-y-3">
            <div className="flex items-start gap-2.5 text-rose-700">
              <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-base font-bold text-slate-900">Hamesha ke liye delete karein?</h2>
                <p className="text-xs text-slate-600 mt-1">
                  Kya aap pakka <strong>{confirmPurge.label}</strong> ko Recycle Bin se hamesha ke liye hatana chahte hain? App mein ye wapas nahi aayega.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmPurge(null)}
                className="py-2.5 border border-slate-300 rounded-xl text-sm font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (confirmPurge.kind === 'party') {
                    purgeParty(confirmPurge.id);
                  } else {
                    purgeTransaction(confirmPurge.id);
                  }
                  setConfirmPurge(null);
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

export default function AuditPage() {
  return (
    <Suspense fallback={<div className="p-6 text-center text-sm text-slate-500">Loading...</div>}>
      <AuditContent />
    </Suspense>
  );
}
