'use client';

import { usePathname } from 'next/navigation';
import { useUdhaarStore } from '@/store/useUdhaarStore';

export function GloduButton() {
  const pathname = usePathname();
  const isModalOpen = useUdhaarStore((s) => s.isModalOpen);

  if (pathname?.startsWith('/c/') || pathname === '/settings' || isModalOpen) return null;

  const bottomClass =
    pathname === '/' || pathname === '/cashbook'
      ? 'bottom-[63px]'
      : pathname?.startsWith('/party/')
      ? 'bottom-2.5'
      : 'bottom-[66px]';

  return (
    <a
      href="https://muse.ai"
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Open Glodu AI Assistant"
      className={`fixed ${bottomClass} right-[max(0.75rem,calc(50%-13.25rem))] z-40 flex flex-col items-center gap-0.5 group`}
    >
      <div className="h-10 w-10 rounded-full overflow-hidden bg-white shadow-lg border-2 border-emerald-500 transition-transform active:scale-95">
        <img
          src="/glodu.jpg"
          alt="Glodu"
          className="h-full w-full object-cover"
        />
      </div>
      <span className="text-[9px] leading-tight font-bold text-slate-700 bg-white/95 px-1.5 py-0.5 rounded-full shadow-xs border border-slate-200">
        Glodu
      </span>
    </a>
  );
}
