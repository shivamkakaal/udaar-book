'use client';

import { useEffect } from 'react';
import Link from 'next/link';

export default function AppError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl p-5 shadow-sm text-center space-y-3">
        <h2 className="text-base font-bold text-slate-900">Page load mein rukawat aayi</h2>
        <p className="text-xs text-slate-600">
          Koi data delete nahi hua hai. Neeche button dabakar page dobara kholein.
        </p>
        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={() => retry()}
            className="py-2.5 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-bold"
          >
            Dobara Koshish
          </button>
          <Link
            href="/"
            className="py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold flex items-center justify-center"
          >
            Home Par Jayein
          </Link>
        </div>
      </div>
    </div>
  );
}
