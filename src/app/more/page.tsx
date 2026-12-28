'use client';

import { Suspense } from 'react';
import Link from 'next/link';
import {
  Settings,
  Upload,
  Trash2,
  Download,
  ShieldCheck,
  ChevronRight,
} from 'lucide-react';
import { useUdhaarStore } from '@/store/useUdhaarStore';
import { BottomNav } from '@/components/BottomNav';
import { InstallPromptBanner } from '@/components/InstallPromptBanner';

function MoreContent() {
  const { books, activeBookId, parties, transactions } = useUdhaarStore();
  const activeBook = books.find((b) => b.id === activeBookId) ?? books[0];
  const recycleCount =
    parties.filter((p) => p.bookId === activeBookId && Boolean(p.isDeleted)).length +
    transactions.filter((t) => t.bookId === activeBookId && (t.isVoid || t.archivedFromUi)).length;

  const items = [
    {
      href: '/settings',
      title: 'Settings',
      subtitle: 'Byaaj rate, grace period, UPI ID, Auto Message, Logout',
      icon: Settings,
      color: 'bg-teal-50 text-teal-700',
    },
    {
      href: '/settings#bulk-upload',
      title: 'Bulk Upload Customers',
      subtitle: 'Excel / CSV template se ek saath customers add karein',
      icon: Upload,
      color: 'bg-emerald-50 text-emerald-700',
    },
    {
      href: '/audit?tab=recycle',
      title: `Recycle Bin${recycleCount > 0 ? ` (${recycleCount})` : ''}`,
      subtitle: 'Delete ki gayi parties aur entries wapas layein',
      icon: Trash2,
      color: 'bg-amber-50 text-amber-700',
    },
    {
      href: '/settings#backup',
      title: 'Backup & Restore',
      subtitle: 'JSON backup download aur restore karein',
      icon: Download,
      color: 'bg-indigo-50 text-indigo-700',
    },
    {
      href: '/audit?tab=audit',
      title: 'Audit Log',
      subtitle: 'Har entry, edit, aur message history dekhein',
      icon: ShieldCheck,
      color: 'bg-slate-100 text-slate-700',
    },
  ];

  return (
    <div className="min-h-screen bg-slate-50 pb-44">
      <header className="bg-slate-900 text-white px-4 py-4">
        <h1 className="text-base font-bold">More Options</h1>
        <p className="text-xs text-slate-300 mt-0.5">{activeBook?.name}</p>
      </header>

      <InstallPromptBanner alwaysShowInSettings />

      <div className="p-4 space-y-2.5">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className="flex items-center justify-between gap-3 bg-white p-3.5 rounded-2xl border border-slate-200 hover:border-teal-300 transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className={`p-2.5 rounded-xl shrink-0 ${item.color}`}>
                  <Icon className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900">{item.title}</div>
                  <div className="text-xs text-slate-500 mt-0.5">{item.subtitle}</div>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
            </Link>
          );
        })}
        <div className="h-32 shrink-0" aria-hidden="true" />
      </div>

      <BottomNav />
    </div>
  );
}

export default function MorePage() {
  return (
    <Suspense fallback={<div className="p-6 text-center text-sm text-slate-500">Loading...</div>}>
      <MoreContent />
    </Suspense>
  );
}
