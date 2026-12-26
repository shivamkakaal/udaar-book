'use client';

import { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { Lock, Delete } from 'lucide-react';

const PIN_KEY = 'udhaar_app_pin';
const UNLOCKED_KEY = 'udhaar_app_unlocked';

export function PinLockGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isPublicCustomerRoute = pathname?.startsWith('/c/');

  const [unlocked, setUnlocked] = useState(true);
  const [pinInput, setPinInput] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (isPublicCustomerRoute) return;
    const isUnlocked = sessionStorage.getItem(UNLOCKED_KEY) === '1';
    if (!isUnlocked) {
      setUnlocked(false);
    }
  }, [isPublicCustomerRoute]);

  if (isPublicCustomerRoute || unlocked) {
    return <>{children}</>;
  }

  const savedPin =
    typeof window !== 'undefined'
      ? localStorage.getItem(PIN_KEY) || '1234'
      : '1234';

  const handleDigit = (d: string) => {
    if (pinInput.length >= 4) return;
    const next = pinInput + d;
    setPinInput(next);
    setError('');

    if (next.length === 4) {
      if (next === savedPin) {
        sessionStorage.setItem(UNLOCKED_KEY, '1');
        setUnlocked(true);
      } else {
        setError('Galat PIN! Default PIN: 1234');
        setTimeout(() => setPinInput(''), 300);
      }
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-teal-700 text-white p-6">
      <div className="bg-teal-800/70 p-4 rounded-full mb-4">
        <Lock className="h-8 w-8 text-teal-200" />
      </div>
      <h1 className="text-xl font-bold">Udhaar Book (उधार बुक)</h1>
      <p className="text-xs text-teal-100 mt-1 mb-6">
        4-digit PIN daalein (Default: 1234)
      </p>

      <div className="flex gap-3 mb-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className={`h-4 w-4 rounded-full border-2 border-white ${
              pinInput.length > i ? 'bg-white' : 'bg-transparent'
            }`}
          />
        ))}
      </div>

      {error && <p className="text-xs text-rose-200 font-medium mb-3">{error}</p>}

      <div className="grid grid-cols-3 gap-3 w-64 mt-2">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button
            key={d}
            onClick={() => handleDigit(d)}
            className="h-14 rounded-2xl bg-teal-800/60 hover:bg-teal-800 text-lg font-bold active:scale-95"
          >
            {d}
          </button>
        ))}
        <div />
        <button
          onClick={() => handleDigit('0')}
          className="h-14 rounded-2xl bg-teal-800/60 hover:bg-teal-800 text-lg font-bold active:scale-95"
        >
          0
        </button>
        <button
          onClick={() => setPinInput((p) => p.slice(0, -1))}
          className="h-14 rounded-2xl bg-teal-800/40 hover:bg-teal-800 flex items-center justify-center active:scale-95"
        >
          <Delete className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
}
