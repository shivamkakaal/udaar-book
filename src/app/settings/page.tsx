'use client';

import { useState, useEffect } from 'react';
import { CheckCircle2, Download, Upload, LogOut, Trash2 } from 'lucide-react';
import { useUdhaarStore, Book } from '@/store/useUdhaarStore';
import { createClient } from '@/lib/supabase/client';
import { DEFAULT_UPI_ID, resolveUpiId } from '@/lib/format';
import { BottomNav } from '@/components/BottomNav';
import { InstallPromptBanner } from '@/components/InstallPromptBanner';

function SettingsForm({ book }: { book: Book }) {
  const {
    parties,
    transactions,
    adjustments,
    books,
    updateBookPolicy,
    updateReminderSchedule,
    autoSendMessage,
    messageChannel,
    setMessageSettings,
    bulkImportParties,
    purgeParty,
  } = useUdhaarStore();
  const [bulkStatus, setBulkStatus] = useState<string | null>(null);

  const [interestEnabled, setInterestEnabled] = useState(book.defaultPolicy.interestEnabled);
  const [graceValue, setGraceValue] = useState(String(book.defaultPolicy.graceValue));
  const [graceUnit, setGraceUnit] = useState<'days' | 'months'>(book.defaultPolicy.graceUnit);
  const [ratePercent, setRatePercent] = useState(String(book.defaultPolicy.ratePercent));
  const [ratePeriod, setRatePeriod] = useState<'monthly' | 'yearly'>(book.defaultPolicy.ratePeriod);
  const [interestType, setInterestType] = useState<'simple' | 'compound'>(book.defaultPolicy.interestType);
  const [upiId, setUpiId] = useState(resolveUpiId(book.upiId));
  const [overdueIntervals, setOverdueIntervals] = useState(() => {
    const arr = book.reminderSchedule?.overdueIntervals;
    return Array.isArray(arr) && arr.length > 0 ? arr.join(', ') : '15, 30, 60';
  });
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
      upiId.trim() || DEFAULT_UPI_ID
    );
    const parsedIntervals = overdueIntervals
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => n > 0);
    const finalIntervals = parsedIntervals.length ? parsedIntervals : [15, 30, 60];
    if (parsedIntervals.length === 0) {
      setOverdueIntervals('15, 30, 60');
    }
    updateReminderSchedule(book.id, {
      beforeDueDays: 3,
      onDueDate: true,
      overdueIntervals: finalIntervals,
      smsFallback,
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  };

  return (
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

      <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
          Message Option (Entry ke baad)
        </h2>
        <label className="flex items-center justify-between text-sm font-medium text-slate-800">
          <span>Entry ke baad customer ko message bhejein</span>
          <input
            type="checkbox"
            checked={autoSendMessage}
            onChange={(e) =>
              setMessageSettings({
                autoSendMessage: e.target.checked,
                messageChannel,
              })
            }
            className="h-4 w-4 accent-emerald-600"
          />
        </label>
        {autoSendMessage && (
          <div>
            <div className="text-xs text-slate-600 mb-1.5">Default Channel</div>
            <div className="grid grid-cols-2 gap-2">
              {(['whatsapp', 'sms'] as const).map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() =>
                    setMessageSettings({
                      autoSendMessage,
                      messageChannel: ch,
                    })
                  }
                  className={`py-2 rounded-lg text-xs font-semibold border ${
                    messageChannel === ch
                      ? 'bg-emerald-50 border-emerald-600 text-emerald-700'
                      : 'border-slate-200 text-slate-600 bg-white'
                  }`}
                >
                  {ch === 'whatsapp' ? 'WhatsApp' : 'SMS'}
                </button>
              ))}
            </div>
          </div>
        )}
        <p
          className={`text-[11px] font-medium ${
            autoSendMessage ? 'text-emerald-700' : 'text-slate-500'
          }`}
        >
          {autoSendMessage
            ? `ON: Entry save karte hi ${messageChannel === 'sms' ? 'SMS' : 'WhatsApp'} message automatically khul jayega (aap bas Send dabana).`
            : 'OFF: Entry save karne par message khud nahi khulega (entry form se manually tick kar sakte hain).'}
        </p>
        <p className="text-[11px] text-slate-500">
          Dukaan: <strong>Kathua Fresh</strong> • Har message ke end mein order link jayega.
        </p>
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
            placeholder={DEFAULT_UPI_ID}
            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-medium"
          />
          <p className="text-[11px] text-slate-500 mt-1">
            Default: <span className="font-mono font-semibold">{DEFAULT_UPI_ID}</span> (Request Money, QR Code aur Reminder mein dikhta hai)
          </p>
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

      <div id="bulk-upload" className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
          Bulk Upload Customers (Excel / CSV)
        </h2>
        <p className="text-[11px] text-slate-500">
          Template download karke Excel mein bharein (Name, Phone, Type, OpeningBalance, Direction, Address, GSTIN), phir CSV upload karein.
        </p>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              const csv =
                'Name,Phone,Type,OpeningBalance,Direction,Address,GSTIN\n' +
                'Ramesh Kumar,9876543210,customer,1500,gave,Kathua,\n' +
                'Mahajan Traders,9811122233,supplier,5000,got,Jammu,01ABCDE1234F1Z5\n';
              const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.style.display = 'none';
              a.download = 'udhaar-bulk-template.csv';
              document.body.appendChild(a);
              a.click();
              document.body.removeChild(a);
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            }}
            className="flex items-center justify-center gap-1.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-semibold"
          >
            <Download className="h-3.5 w-3.5" />
            Template CSV
          </button>
          <label className="flex items-center justify-center gap-1.5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold cursor-pointer">
            <Upload className="h-3.5 w-3.5" />
            Upload CSV
            <input
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = () => {
                  const text = String(reader.result || '');
                  const lines = text.split(/\r?\n/).filter((l) => l.trim());
                  if (lines.length < 2) {
                    setBulkStatus('CSV khali hai ya sirf header hai.');
                    return;
                  }
                  const rows = lines.slice(1).map((line) => {
                    const cols = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
                    const [name = '', phone = '', rawType = 'customer', rawBal = '0', rawDir = 'gave', address = '', gstin = ''] = cols;
                    const balNum = Number(rawBal) || 0;
                    return {
                      name,
                      phone,
                      type: (rawType.toLowerCase() === 'supplier' ? 'supplier' : 'customer') as 'customer' | 'supplier',
                      openingBalancePaise: balNum > 0 ? Math.round(balNum * 100) : 0,
                      openingDirection: (rawDir.toLowerCase() === 'got' ? 'got' : 'gave') as 'gave' | 'got',
                      address,
                      gstin,
                    };
                  });
                  const count = bulkImportParties(rows);
                  setBulkStatus(`${count} customers add ho gaye!`);
                };
                reader.readAsText(file);
                e.target.value = '';
              }}
            />
          </label>
        </div>
        {bulkStatus && (
          <p className="text-xs font-semibold text-emerald-700">{bulkStatus}</p>
        )}
      </div>

      <div id="backup" className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
          Backup & Account
        </h2>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              const data = JSON.stringify({ books, parties, transactions, adjustments }, null, 2);
              const blob = new Blob([data], { type: 'application/json' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.style.display = 'none';
              a.download = `udhaar-backup-${new Date().toISOString().slice(0, 10)}.json`;
              document.body.appendChild(a);
              a.click();
              document.body.removeChild(a);
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            }}
            className="flex items-center justify-center gap-1.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-semibold"
          >
            <Download className="h-3.5 w-3.5" />
            Export Backup
          </button>
          <label className="flex items-center justify-center gap-1.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-semibold cursor-pointer">
            <Upload className="h-3.5 w-3.5" />
            Restore Backup
            <input
              type="file"
              accept="application/json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = () => {
                  try {
                    const parsed = JSON.parse(reader.result as string);
                    if (parsed.parties && parsed.transactions) {
                      useUdhaarStore.setState({
                        parties: parsed.parties,
                        transactions: parsed.transactions,
                        adjustments: parsed.adjustments ?? [],
                      });
                      alert('Backup restore ho gaya!');
                    }
                  } catch {
                    alert('Invalid backup file');
                  }
                };
                reader.readAsText(file);
              }}
            />
          </label>
        </div>
        <button
          type="button"
          onClick={() => {
            const demoNames = ['Rahul Sharma', 'Aman Verma', 'Suresh Wholesale', 'QA Test Edited'];
            const matches = useUdhaarStore
              .getState()
              .parties.filter((p) => demoNames.includes(p.name));
            for (const p of matches) {
              purgeParty(p.id);
            }
            alert('Demo data clear ho gaya!');
          }}
          className="w-full flex items-center justify-center gap-1.5 py-2.5 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded-xl text-xs font-semibold"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Demo Data Delete Karein
        </button>
        <button
          type="button"
          onClick={async () => {
            const supabase = createClient();
            await supabase.auth.signOut();
            window.location.reload();
          }}
          className="w-full flex items-center justify-center gap-1.5 py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-xl text-xs font-semibold"
        >
          <LogOut className="h-3.5 w-3.5" />
          Logout
        </button>
      </div>
    </form>
  );
}

export default function SettingsPage() {
  const { books, activeBookId, hydrateFromServer } = useUdhaarStore();
  useEffect(() => {
    hydrateFromServer();
  }, [hydrateFromServer]);
  const book = books.find((b) => b.id === activeBookId) ?? books[0];
  const scheduleIntervals =
    book.reminderSchedule?.overdueIntervals?.length
      ? book.reminderSchedule.overdueIntervals.join(',')
      : '15,30,60';
  const formKey = `${book.id}:${book.defaultPolicy.interestEnabled}:${book.defaultPolicy.graceValue}:${book.defaultPolicy.graceUnit}:${book.defaultPolicy.ratePercent}:${book.defaultPolicy.ratePeriod}:${book.defaultPolicy.interestType}:${resolveUpiId(book.upiId)}:${scheduleIntervals}:${book.reminderSchedule?.smsFallback ?? true}`;

  return (
    <div className="min-h-screen bg-slate-50 pb-24">
      <header className="bg-teal-700 text-white px-4 py-4">
        <h1 className="text-base font-bold">Admin Settings</h1>
        <p className="text-xs text-teal-100 mt-0.5">{book.name}</p>
      </header>

      <InstallPromptBanner alwaysShowInSettings />
      <SettingsForm key={formKey} book={book} />

      <BottomNav />
    </div>
  );
}
