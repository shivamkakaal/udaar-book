'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Home, Wallet, BarChart3, Settings, ShieldCheck } from 'lucide-react';

export function BottomNav() {
  const pathname = usePathname();

  const items = [
    { href: '/', label: 'Khata', icon: Home },
    { href: '/cashbook', label: 'Cashbook', icon: Wallet },
    { href: '/reports', label: 'Reports', icon: BarChart3 },
    { href: '/audit', label: 'Audit', icon: ShieldCheck },
    { href: '/settings', label: 'Settings', icon: Settings },
  ];

  return (
    <nav className="fixed bottom-0 left-1/2 z-40 w-full max-w-md -translate-x-1/2 border-t border-slate-200 bg-white/95 backdrop-blur">
      <div className="grid grid-cols-5">
        {items.map((item) => {
          const active = pathname === item.href;
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center justify-center py-2.5 text-[11px] font-medium transition-colors ${
                active ? 'text-emerald-700' : 'text-slate-400 hover:text-slate-700'
              }`}
            >
              <Icon className={`h-5 w-5 mb-0.5 ${active ? 'stroke-[2.5]' : ''}`} />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
