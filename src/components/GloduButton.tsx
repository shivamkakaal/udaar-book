'use client';

import { usePathname } from 'next/navigation';
import { useUdhaarStore } from '@/store/useUdhaarStore';

export function GloduButton() {
  const pathname = usePathname();
  const isModalOpen = useUdhaarStore((s) => s.isModalOpen);

  if (pathname?.startsWith('/c/') || pathname === '/settings' || isModalOpen) return null;

  const bottomClass =
    pathname === '/'
      ? 'bottom-[63px]'
      : pathname === '/cashbook'
      ? 'bottom-32'
      : pathname?.startsWith('/party/')
      ? 'bottom-20'
      : 'bottom-[68px]';

  return (
    <a
      href="https://muse.ai"
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Open Glodu AI Assistant"
      className={`fixed ${bottomClass} right-3.5 md:right-[calc(50%-13.25rem)] z-40 flex flex-col items-center gap-0.5 group`}
    >
      <div className="h-11 w-11 rounded-full overflow-hidden bg-white shadow-lg border-2 border-emerald-500 transition-transform active:scale-95">
        <img
          src="/glodu.jpg"
          alt="Glodu"
          className="h-full w-full object-cover"
        />
      </div>
      <span className="text-[10px] font-bold text-slate-700 bg-white/95 px-1.5 py-0.2 rounded-full shadow-xs border border-slate-200">
        Glodu
      </span>
    </a>
  );
}
