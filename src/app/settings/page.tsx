'use client';

import { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { useUdhaarStore } from '@/store/useUdhaarStore';
import { BottomNav } from '@/components/BottomNav';

export default function SettingsPage() {
  const { books, activeBookId, updateBookPolicy, updateReminderSchedule } = useUdhaarStore();
  const book = books.find((b) => b.id === activeBookId) ?? books[0];

  const [interestEnabled, setInterestEnabled] = useState(book.defaultPolicy.interestEnabled);
  const [graceValue, setGraceValue] = useState(String(book.defaultPolicy.graceValue));
  const [graceUnit, setGraceUnit] = useState<'days' | 'months'>(book.defaultPolicy.graceUnit);
  const [ratePercent, setRatePercent] = useState(String(book.defaultPolicy.ratePercent));
  const [ratePeriod, setRatePeriod] = useState<'monthly' | 'yearly'>(book.defaultPolicy.ratePeriod);
  const [interestType, setInterestType] = useState<'simple' | 'compound'>(book.defaultPolicy.interestType);
  const [upiId, setUpiId] = useState(book.upiId);
  const [overdueIntervals, setOverdueIntervals] = useState(
    (book.reminderSchedule?.overdueIntervals ?? [15, 30, 60]).join(', ')
  );
  const [smsFallback, setSmsFallback] = useState(
    book.reminderSchedule?.smsFallback ?? true
  );
  const [saved, setSaved] = useState(false);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    updateBookPolicy(
      book.id,
      {
        ...book.defaultPolicy,
        interestEnabled,
        graceValue: Number(graceValue) || 0,
        graceUnit,
        ratePercent: Number(ratePercent) || 0,
        ratePeriod,
        interestType,
      },
      upiId.trim()
    );
    const parsedIntervals = overdueIntervals
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => n > 0);
    updateReminderSchedule(book.id, {
      beforeDueDays: 3,
      onDueDate: true,
      overdueIntervals: parsedIntervals.length ? parsedIntervals : [15, 30, 60],
      smsFallback,
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  };

  return (
    <div className="min-h-screen bg-slate-50 pb-24">
      <header className="bg-teal-700 text-white px-4 py-4">
        <h1 className="text-base font-bold">Admin Settings</h1>
        <p className="text-xs text-teal-100 mt-0.5">{book.name}</p>
      </header>

      <form onSubmit={handleSave} className="p-4 space-y-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Default Interest Policy
          </h2>

          <label className="flex items-center justify-between text-sm font-medium text-slate-800">
            <span>Byaaj (Interest) Enabled</span>
            <input
              type="checkbox"
              checked={interestEnabled}
              onChange={(e) => setInterestEnabled(e.target.checked)}
              className="h-4 w-4 accent-teal-700"
            />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs text-slate-600 mb-1">Grace Period</label>
              <input
                type="number"
                value={graceValue}
                onChange={(e) => setGraceValue(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">Unit</label>
              <select
                value={graceUnit}
                onChange={(e) => setGraceUnit(e.target.value as 'days' | 'months')}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
              >
                <option value="days">Days (Din)</option>
                <option value="months">Months (Mahine)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs text-slate-600 mb-1">Rate (%)</label>
              <input
                type="number"
                step="0.1"
                value={ratePercent}
                onChange={(e) => setRatePercent(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">Period</label>
              <select
                value={ratePeriod}
                onChange={(e) => setRatePeriod(e.target.value as 'monthly' | 'yearly')}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
              >
                <option value="monthly">Per Month</option>
                <option value="yearly">Per Year</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-600 mb-1">Interest Type</label>
            <select
              value={interestType}
              onChange={(e) => setInterestType(e.target.value as 'simple' | 'compound')}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
            >
              <option value="simple">Simple</option>
              <option value="compound">Compound (Monthly)</option>
            </select>
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            UPI Payment Details
          </h2>
          <div>
            <label className="block text-xs text-slate-600 mb-1">Shop UPI ID</label>
            <input
              type="text"
              value={upiId}
              onChange={(e) => setUpiId(e.target.value)}
              placeholder="shop@upi"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Auto Reminder Schedule (WhatsApp + SMS)
          </h2>
          <div>
            <label className="block text-xs text-slate-600 mb-1">
              Overdue Intervals (Din, comma-separated)
            </label>
            <input
              type="text"
              value={overdueIntervals}
              onChange={(e) => setOverdueIntervals(e.target.value)}
              placeholder="15, 30, 60"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
          </div>
          <label className="flex items-center justify-between text-xs font-medium text-slate-800">
            <span>SMS Fallback (agar WhatsApp deliver na ho)</span>
            <input
              type="checkbox"
              checked={smsFallback}
              onChange={(e) => setSmsFallback(e.target.checked)}
              className="h-4 w-4 accent-teal-700"
            />
          </label>
        </div>

        <button
          type="submit"
          className="w-full py-3 bg-teal-700 hover:bg-teal-800 text-white rounded-xl font-bold text-sm"
        >
          Save Settings
        </button>

        {saved && (
          <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-emerald-700">
            <CheckCircle2 className="h-4 w-4" />
            Settings save ho gayi!
          </div>
        )}
      </form>

      <BottomNav />
    </div>
  );
}
