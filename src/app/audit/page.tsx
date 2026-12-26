'use client';

import { ShieldCheck } from 'lucide-react';
import { useUdhaarStore } from '@/store/useUdhaarStore';
import { BottomNav } from '@/components/BottomNav';

export default function AuditPage() {
  const { auditLogs, activeBookId } = useUdhaarStore();
  const logs = auditLogs.filter((l) => l.bookId === activeBookId);

  return (
    <div className="min-h-screen bg-slate-50 pb-24">
      <header className="bg-teal-700 text-white px-4 py-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-teal-200" />
          <h1 className="text-base font-bold">Audit Log</h1>
        </div>
        <p className="text-xs text-teal-100 mt-0.5">
          Zero silent edits — har badlaav ka record
        </p>
      </header>

      <div className="p-4 space-y-2.5">
        {logs.map((log) => (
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
        ))}
      </div>

      <BottomNav />
    </div>
  );
}
