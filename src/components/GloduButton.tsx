'use client';

import { usePathname } from 'next/navigation';
import { Mic } from 'lucide-react';

export function GloduButton() {
  const pathname = usePathname();
  if (pathname?.startsWith('/c/')) return null;

  return (
    <a
      href="https://muse.ai/share/m/ZgpsHuCeSsqw"
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Open Glodu AI Assistant"
      className="fixed bottom-36 right-4 md:right-[calc(50%-13rem)] z-50 flex flex-col items-center gap-0.5 group"
    >
      <div className="h-12 w-12 rounded-full bg-slate-900 hover:bg-slate-800 text-white shadow-lg border border-slate-700 flex items-center justify-center transition-transform active:scale-95">
        <span className="font-extrabold text-base leading-none">G</span>
        <Mic className="h-3 w-3 text-emerald-400 ml-0.5" />
      </div>
      <span className="text-[10px] font-bold text-slate-700 bg-white/90 px-1.5 py-0.2 rounded-full shadow-xs border border-slate-200">
        Glodu
      </span>
    </a>
  );
}
