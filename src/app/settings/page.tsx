'use client';

import { useState, useEffect, useMemo } from 'react';
import { CheckCircle2, Download, Upload, LogOut, Trash2, AlertTriangle, FileSpreadsheet } from 'lucide-react';
import { useUdhaarStore, Book } from '@/store/useUdhaarStore';
import { createClient } from '@/lib/supabase/client';
import { DEFAULT_UPI_ID, resolveUpiId, formatRupees, formatDateIN } from '@/lib/format';
import { parseOldEntriesCsv, planOldEntriesImport, CsvParseResult } from '@/lib/csvImport';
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
    importOldEntriesFromCsv,
    importedCsvHashes,
    csvImportProgress,
    restoreFromBackup,
    forceBypassFlushAndReload,
    purgeParty,
  } = useUdhaarStore();
  const [restoreStatus, setRestoreStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const [isDirectSyncing, setIsDirectSyncing] = useState(false);
  const [directSyncMsg, setDirectSyncMsg] = useState<string | null>(null);
  const [isImportingOld, setIsImportingOld] = useState(false);
  const [bulkStatus, setBulkStatus] = useState<string | null>(null);
  const [oldCsvFile, setOldCsvFile] = useState<{
    fileName: string;
    csvText: string;
    parseResult: CsvParseResult;
  } | null>(null);
  const [oldBackupDone, setOldBackupDone] = useState(false);
  const [oldImportResult, setOldImportResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const oldImportPlan = useMemo(() => {
    if (!oldCsvFile || oldCsvFile.parseResult.error) return null;
    return planOldEntriesImport({
      parseResult: oldCsvFile.parseResult,
      bookId: book.id,
      existingParties: parties,
      existingTransactions: transactions,
      importedCsvHashes,
    });
  }, [oldCsvFile, book.id, parties, transactions, importedCsvHashes]);

  const downloadJsonBackup = () => {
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
  };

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

      <div id="old-entries-import" className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="h-4 w-4 text-teal-700 shrink-0" />
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">
            Purani Entries Import (CSV)
          </h2>
        </div>
        <p className="text-[11px] text-slate-600 leading-relaxed">
          CSV columns: <span className="font-semibold text-slate-800">Date, CustomerName, Note, YouGave, YouGot</span>. Purani entries usi party aur date ke saath add hongi; matched parties ka purana Opening Balance hat jayega taaki balance double na ho.
        </p>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              const csv =
                'Date,CustomerName,Note,YouGave,YouGot\n' +
                '2026-10-15,Ramesh Kumar,2kg Chini & Oil,1500,0\n' +
                '20/10/2026,Ramesh Kumar,Cash jama,0,500\n' +
                '05-11-2026,Sita General,Purana hisaab,2200,0\n';
              const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.style.display = 'none';
              a.download = 'purani-entries-template.csv';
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

          <label className="flex items-center justify-center gap-1.5 py-2.5 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-semibold cursor-pointer">
            <Upload className="h-3.5 w-3.5" />
            CSV File Chunein
            <input
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = () => {
                  try {
                    const csvText = String(reader.result || '');
                    const parseResult = parseOldEntriesCsv(csvText);
                    setOldCsvFile({ fileName: file.name, csvText, parseResult });
                    setOldBackupDone(false);
                    setOldImportResult(null);
                  } catch {
                    setOldImportResult({
                      ok: false,
                      message: 'CSV file padhne mein dikkat aayi — file check karein.',
                    });
                  }
                };
                reader.readAsText(file);
                e.target.value = '';
              }}
            />
          </label>
        </div>

        {oldCsvFile?.parseResult.error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
            {oldCsvFile.parseResult.error}
          </div>
        )}

        {oldCsvFile && oldImportPlan && (
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-900 truncate">
                Preview: {oldCsvFile.fileName}
              </span>
              <button
                type="button"
                onClick={() => setOldCsvFile(null)}
                className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 shrink-0"
              >
                Hatayein
              </button>
            </div>

            {oldImportPlan.isDuplicateFile ? (
              <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 flex items-start gap-2 text-xs font-semibold text-rose-700">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  Ye file pehle hi import ho chuki hai! Duplicate entries se bachne ke liye dobara import roka gaya.
                </span>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-1.5 text-center">
                  <div className="bg-white border border-slate-200 rounded-lg p-2">
                    <div className="text-[10px] text-slate-500">Total Entries</div>
                    <div className="text-sm font-extrabold text-slate-900">
                      {oldImportPlan.entriesToImport.length}
                    </div>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-lg p-2">
                    <div className="text-[10px] text-slate-500">Party Match Hui</div>
                    <div className="text-sm font-extrabold text-emerald-700">
                      {oldImportPlan.matchedPartiesCount}
                    </div>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-lg p-2">
                    <div className="text-[10px] text-slate-500">Nayi Parties</div>
                    <div className="text-sm font-extrabold text-teal-700">
                      {oldImportPlan.newPartyNames.length}
                    </div>
                  </div>
                </div>

                {oldImportPlan.matchedPartyNames.length > 0 && (
                  <p className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                    Matched: <strong>{oldImportPlan.matchedPartyNames.join(', ')}</strong>
                  </p>
                )}

                {oldImportPlan.newPartyNames.length > 0 && (
                  <p className="text-[11px] text-teal-800 bg-teal-50 border border-teal-200 rounded-lg px-2.5 py-1.5">
                    Nayi banengi: <strong>{oldImportPlan.newPartyNames.join(', ')}</strong>
                  </p>
                )}

                {oldImportPlan.openingBalancesToRemove.length > 0 && (
                  <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                    Double balance rokne ke liye <strong>{oldImportPlan.openingBalancesToRemove.length}</strong> purani Opening Balance entry hata di jayegi (sirf import entries se balance banega).
                  </p>
                )}

                {(oldImportPlan.duplicateEntryCount > 0 || oldCsvFile.parseResult.skippedRows > 0) && (
                  <p className="text-[11px] text-slate-600">
                    {oldImportPlan.duplicateEntryCount > 0
                      ? `${oldImportPlan.duplicateEntryCount} pehle se maujood entries skip hongi. `
                      : ''}
                    {oldCsvFile.parseResult.skippedRows > 0
                      ? `${oldCsvFile.parseResult.skippedRows} khali/invalid rows skip hui.`
                      : ''}
                  </p>
                )}

                {/* Sample Entries Preview */}
                <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-40 overflow-y-auto">
                  {oldImportPlan.entriesToImport.slice(0, 5).map((item, idx) => (
                    <div key={idx} className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]">
                      <div className="min-w-0">
                        <div className="font-bold text-slate-800 truncate">{item.customerName}</div>
                        <div className="text-slate-500 truncate">
                          {formatDateIN(item.date)}
                          {item.note ? ` • ${item.note}` : ''}
                        </div>
                      </div>
                      <span
                        className={`font-bold shrink-0 ${
                          item.direction === 'gave' ? 'text-rose-600' : 'text-emerald-600'
                        }`}
                      >
                        {item.direction === 'gave' ? 'Diya ' : 'Liya '}
                        {formatRupees(item.amountPaise)}
                      </span>
                    </div>
                  ))}
                  {oldImportPlan.entriesToImport.length > 5 && (
                    <div className="px-2.5 py-1 text-[10px] text-center text-slate-400">
                      +{oldImportPlan.entriesToImport.length - 5} aur entries...
                    </div>
                  )}
                </div>

                {/* Mandatory Backup Option + Import Button */}
                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      downloadJsonBackup();
                      setOldBackupDone(true);
                    }}
                    className={`w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-bold border ${
                      oldBackupDone
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                        : 'bg-white border-slate-300 hover:bg-slate-100 text-slate-800'
                    }`}
                  >
                    <Download className="h-3.5 w-3.5" />
                    {oldBackupDone ? 'Backup Download Ho Gaya ✓' : '1. Pehle Backup Download Karein (.json)'}
                  </button>

                  <button
                    type="button"
                    disabled={isImportingOld || Boolean(csvImportProgress)}
                    onClick={async () => {
                      if (isImportingOld || csvImportProgress) return;
                      setIsImportingOld(true);
                      setOldImportResult(null);
                      try {
                        const res = await importOldEntriesFromCsv(
                          oldCsvFile.csvText,
                          oldCsvFile.fileName
                        );
                        if (!res.ok) {
                          setOldImportResult({
                            ok: false,
                            message: res.error || 'Import fail ho gaya.',
                          });
                          return;
                        }
                        setOldImportResult({
                          ok: true,
                          message: `${res.importedCount} entries import ho gayi! (${res.matchedPartiesCount} matched, ${res.newPartiesCount} nayi parties, ${res.removedOpeningCount} Opening Balance hataye gaye)`,
                        });
                        setOldCsvFile(null);
                      } catch (err) {
                        setOldImportResult({
                          ok: false,
                          message: `Import error: ${err instanceof Error ? err.message : 'Unknown error'}. Duplicate guard nahi laga — dubara try karein.`,
                        });
                      } finally {
                        setIsImportingOld(false);
                      }
                    }}
                    className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-xl text-xs font-bold shadow-sm"
                  >
                    {csvImportProgress
                      ? `Background mein upload ho raha hai (${csvImportProgress.doneEntries}/${csvImportProgress.totalEntries} • Batch ${csvImportProgress.doneChunks}/${csvImportProgress.totalChunks})...`
                      : isImportingOld
                      ? 'Batches taiyaar ho rahe hain...'
                      : `2. ${oldImportPlan.entriesToImport.length} Entries Import Karein`}
                  </button>

                  {csvImportProgress && (
                    <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-900 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span>
                          {csvImportProgress.phase === 'applying'
                            ? 'Final save ho raha hai...'
                            : `Batch ${csvImportProgress.doneChunks + 1}/${csvImportProgress.totalChunks} bheja ja raha hai`}
                        </span>
                        <span>
                          {csvImportProgress.doneEntries}/{csvImportProgress.totalEntries}
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-amber-200 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-emerald-600 transition-all duration-300"
                          style={{
                            width: `${
                              csvImportProgress.totalEntries > 0
                                ? Math.round(
                                    (csvImportProgress.doneEntries / csvImportProgress.totalEntries) * 100
                                  )
                                : 0
                            }%`,
                          }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {oldImportResult && (
          <div
            className={`p-3 rounded-xl text-xs font-semibold ${
              oldImportResult.ok
                ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border border-rose-200 text-rose-700'
            }`}
          >
            {oldImportResult.message}
          </div>
        )}
      </div>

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
            onClick={downloadJsonBackup}
            className="flex items-center justify-center gap-1.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-semibold"
          >
            <Download className="h-3.5 w-3.5" />
            Export Backup
          </button>
          <label className="flex items-center justify-center gap-1.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-semibold cursor-pointer">
            <Upload className="h-3.5 w-3.5" />
            {isRestoring ? 'Restore ho raha hai...' : 'Restore Backup'}
            <input
              type="file"
              accept="application/json"
              disabled={isRestoring}
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = async () => {
                  try {
                    const parsed = JSON.parse(reader.result as string);
                    if (!Array.isArray(parsed.parties) || !Array.isArray(parsed.transactions)) {
                      setRestoreStatus({ ok: false, message: 'Invalid backup file format.' });
                      return;
                    }
                    setIsRestoring(true);
                    setRestoreStatus({
                      ok: true,
                      message: 'Backup restore aur server overwrite ho raha hai...',
                    });
                    const res = await restoreFromBackup({
                      books: Array.isArray(parsed.books) ? parsed.books : undefined,
                      parties: parsed.parties,
                      transactions: parsed.transactions,
                      adjustments: Array.isArray(parsed.adjustments) ? parsed.adjustments : [],
                    });
                    setIsRestoring(false);
                    if (res.ok) {
                      setRestoreStatus({
                        ok: true,
                        message: `Backup aur Server dono restore ho gaye! (${parsed.parties.length} parties, ${parsed.transactions.length} entries — purana server data overwrite ho gaya ✓)`,
                      });
                    } else {
                      setRestoreStatus({
                        ok: false,
                        message: `Local restore ho gaya, server overwrite retry mein hai: ${res.error || 'Offline/Error'}`,
                      });
                    }
                  } catch {
                    setIsRestoring(false);
                    setRestoreStatus({ ok: false, message: 'Invalid backup JSON file.' });
                  }
                };
                reader.readAsText(file);
                e.target.value = '';
              }}
            />
          </label>
        </div>
        {restoreStatus && (
          <div
            className={`p-2.5 rounded-xl text-xs font-semibold ${
              restoreStatus.ok
                ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border border-rose-200 text-rose-700'
            }`}
          >
            {restoreStatus.message}
          </div>
        )}
        <button
          type="button"
          disabled={isDirectSyncing}
          onClick={async () => {
            if (isDirectSyncing) return;
            setIsDirectSyncing(true);
            setDirectSyncMsg('Pending entries direct batch me server par bhej kar cache reset ho raha hai...');
            const res = await forceBypassFlushAndReload();
            setIsDirectSyncing(false);
            if (res.ok) {
              setDirectSyncMsg(
                `Done ✓ (${res.uploadedParties} parties, ${res.uploadedTxs} entries upload, cache reset & fresh load — Synced!)`
              );
            } else {
              setDirectSyncMsg(`Error: ${res.error || 'Direct sync fail ho gaya'}`);
            }
          }}
          className="w-full flex items-center justify-center gap-1.5 py-2.5 bg-teal-50 hover:bg-teal-100 disabled:opacity-60 text-teal-800 rounded-xl text-xs font-bold border border-teal-200"
        >
          {isDirectSyncing ? 'Direct Sync + Reset chal raha hai...' : 'Direct Queue Sync + Fresh Reload (Stuck Sync Fix)'}
        </button>
        {directSyncMsg && (
          <p className="text-[11px] font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 break-words">
            {directSyncMsg}
          </p>
        )}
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
