'use client';

import { Suspense, useState, useMemo, useEffect, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  MessageCircle,
  Phone,
  Share2,
  AlertTriangle,
  CheckCircle2,
  Trash2,
  Pencil,
  Percent,
  Camera,
  Mic,
  Square,
  Printer,
  Copy,
  Download,
  QrCode,
  FileSpreadsheet,
  FileText,
  Send,
  Calculator,
  X,
} from 'lucide-react';
import { useUdhaarStore, resolvePartyPolicy, resolveEffectiveTxPolicy } from '@/store/useUdhaarStore';
import { PromiseDateInput } from '@/components/PromiseDateInput';
import {
  formatRupees,
  formatDateIN,
  formatTimeIN,
  todayIST,
  buildEntryMessage,
  buildReminderMessage,
  buildPaymentFooter,
  buildWhatsAppUrl,
  buildSmsUrl,
  buildUpiDeepLink,
  SHOP_DISPLAY_NAME,
  MESSAGE_FOOTER,
  MessageLanguage,
  resolveUpiId,
} from '@/lib/format';
import { computeLedgerInterest, computeInterestFreeTill, addDays } from '@/lib/interest/engine';
import { CreditEntry, EntryInterestState, PaymentEvent, WaiverEvent } from '@/lib/interest/types';
import { computeTrustScore } from '@/lib/trustScore';

function PartyLedgerContent() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const {
    parties,
    books,
    transactions,
    adjustments,
    getPartyBalance,
    addTransaction,
    voidTransaction,
    restoreTransaction,
    permanentDeleteTransaction,
    editTransaction,
    editParty,
    deleteParty,
    archiveParty,
    logReminder,
    confirmMessageSent,
    addWaiver,
    setPromiseDate,
    setModalOpen,
    hydrateFromServer,
    syncStatus,
    pendingSyncCount,
    auditLogs,
    autoSendMessage,
    messageChannel,
    setMessageSettings,
  } = useUdhaarStore();

  const party = parties.find((p) => p.id === id);
  const book = books.find((b) => b.id === party?.bookId) ?? books[0];

  const [entryModal, setEntryModal] = useState<'gave' | 'got' | null>(null);
  const [amountRs, setAmountRs] = useState('');
  const [entryDate, setEntryDate] = useState(todayIST());
  const [note, setNote] = useState('');
  const [paymentMode, setPaymentMode] = useState<'cash' | 'upi' | 'bank'>('cash');
  const [billPhotoUrl, setBillPhotoUrl] = useState<string | undefined>(undefined);
  const [voiceNoteUrl, setVoiceNoteUrl] = useState<string | undefined>(undefined);
  const [isRecording, setIsRecording] = useState(false);
  const [mediaRecorder, setMediaRecorder] = useState<MediaRecorder | null>(null);
  const [sendWa, setSendWa] = useState(true);
  const [calcExpr, setCalcExpr] = useState('');
  const [calcMemory, setCalcMemory] = useState(0);
  const [isNoteFocused, setIsNoteFocused] = useState(false);
  const [limitConfirmed, setLimitConfirmed] = useState(false);
  const [limitOverrideReason, setLimitOverrideReason] = useState('');
  const [isSavingEntry, setIsSavingEntry] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [isSavingPartyEdit, setIsSavingPartyEdit] = useState(false);
  const savingEntryRef = useRef(false);
  const savingEditRef = useRef(false);
  const savingPartyEditRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noteBlurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      if (noteBlurTimerRef.current) clearTimeout(noteBlurTimerRef.current);
    };
  }, []);

  const [reminderModal, setReminderModal] = useState(false);
  const [reminderDraft, setReminderDraft] = useState('');
  const [reminderLang, setReminderLang] = useState<MessageLanguage>('hinglish');

  const [requestMoneyModal, setRequestMoneyModal] = useState(false);
  const [qrAmountRs, setQrAmountRs] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copiedUpi, setCopiedUpi] = useState(false);

  const [noPhoneNotice, setNoPhoneNotice] = useState<string | null>(null);

  const [waiverModal, setWaiverModal] = useState(false);
  const [waiverRs, setWaiverRs] = useState('');
  const [waiverReason, setWaiverReason] = useState('');

  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  const [editAmountRs, setEditAmountRs] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editBillPhotoUrl, setEditBillPhotoUrl] = useState<string | undefined>(undefined);

  const [voidingTxId, setVoidingTxId] = useState<string | null>(null);
  const [voidReasonInput, setVoidReasonInput] = useState('');
  const [deletingTxId, setDeletingTxId] = useState<string | null>(null);

  const [editPartyModal, setEditPartyModal] = useState(false);
  const [epName, setEpName] = useState('');
  const [epPhone, setEpPhone] = useState('');
  const [epAddress, setEpAddress] = useState('');
  const [epGstin, setEpGstin] = useState('');
  const [epDueDate, setEpDueDate] = useState('');
  const [epLimit, setEpLimit] = useState('');
  const [epInterest, setEpInterest] = useState(true);
  const [epGraceDays, setEpGraceDays] = useState('');
  const [epRatePercent, setEpRatePercent] = useState('');
  const [epLang, setEpLang] = useState<MessageLanguage>('hinglish');
  const [deletePartyConfirm, setDeletePartyConfirm] = useState(false);

  const [lastReceipt, setLastReceipt] = useState<{ url: string; channel: 'whatsapp' | 'sms' } | null>(null);
  const [visibleTxState, setVisibleTxState] = useState({ partyId: '', count: 50 });
  const visibleTxCount = visibleTxState.partyId === id ? visibleTxState.count : 50;

  const isAnyModalOpen = Boolean(
    entryModal ||
      waiverModal ||
      editingTxId ||
      voidingTxId ||
      deletingTxId ||
      editPartyModal ||
      reminderModal ||
      requestMoneyModal
  );

  useEffect(() => {
    setModalOpen(isAnyModalOpen);
    return () => setModalOpen(false);
  }, [isAnyModalOpen, setModalOpen]);

  useEffect(() => {
    if (typeof navigator !== 'undefined') {
      useUdhaarStore.setState({
        syncStatus: navigator.onLine ? 'connected' : 'offline',
      });
    }
    hydrateFromServer();
    if (
      typeof navigator !== 'undefined' &&
      navigator.onLine &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
    ) {
      fetch(`/api/sync?partyBills=${encodeURIComponent(id)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((res) => {
          const bills = Array.isArray(res?.bills)
            ? (res.bills as Array<{ id: string; bill_photo_path: string }>)
            : [];
          if (bills.length === 0) return;
          const map = new Map(bills.map((b) => [String(b.id), String(b.bill_photo_path)]));
          useUdhaarStore.setState((s) => ({
            transactions: s.transactions.map((t) => {
              const fetched = map.get(t.id);
              return fetched && !t.billPhotoUrl ? { ...t, billPhotoUrl: fetched } : t;
            }),
          }));
        })
        .catch(() => {});
    }
    const onOnline = () => {
      useUdhaarStore.setState({ syncStatus: 'connected' });
      hydrateFromServer();
    };
    const onOffline = () => useUdhaarStore.setState({ syncStatus: 'offline' });
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [hydrateFromServer, id]);

  const partyTxs = useMemo(
    () =>
      transactions
        .filter((t) => t.partyId === id && !t.archivedFromUi)
        .sort((a, b) => b.entryDate.localeCompare(a.entryDate) || b.createdAt.localeCompare(a.createdAt)),
    [transactions, id]
  );

  const runningLedgerRows = useMemo(() => {
    const sortedAsc = [...partyTxs].sort(
      (a, b) => a.entryDate.localeCompare(b.entryDate) || a.createdAt.localeCompare(b.createdAt)
    );
    const creditDir = party?.type === 'supplier' ? 'got' : 'gave';
    let running = 0;
    return sortedAsc.map((tx) => {
      if (!tx.isVoid) {
        running += tx.direction === creditDir ? tx.amountPaise : -tx.amountPaise;
      }
      return { tx, balancePaise: running };
    });
  }, [partyTxs, party?.type]);

  const runningBalanceMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of runningLedgerRows) {
      map.set(r.tx.id, r.balancePaise);
    }
    return map;
  }, [runningLedgerRows]);

  const entryInterestMap = useMemo(() => {
    const map = new Map<string, EntryInterestState>();
    if (!party) return map;
    const activeTxs = partyTxs.filter((t) => !t.isVoid && !t.archivedFromUi);
    const creditDir = party.type === 'supplier' ? 'got' : 'gave';
    const paymentDir = party.type === 'supplier' ? 'gave' : 'got';

    const creditEntries: CreditEntry[] = activeTxs
      .filter((t) => t.direction === creditDir)
      .map((t) => {
        const effPolicy = resolveEffectiveTxPolicy(t, book.defaultPolicy, party.interestOverride);
        const effGraceTill = t.isOpeningBalance
          ? computeInterestFreeTill(t.entryDate, t.dueDate, effPolicy)
          : t.interestFreeTill;
        return {
          id: t.id,
          principalPaise: t.amountPaise,
          entryDate: t.entryDate,
          dueDate: t.dueDate,
          interestFreeTill: effGraceTill,
          policy: effPolicy,
        };
      });
    const paymentEvents: PaymentEvent[] = activeTxs
      .filter((t) => t.direction === paymentDir)
      .map((t) => ({ id: t.id, date: t.entryDate, amountPaise: t.amountPaise }));
    const waiverEvents: WaiverEvent[] = adjustments
      .filter((a) => a.partyId === party.id)
      .map((a) => ({
        id: a.id,
        date: a.date,
        entryId: a.transactionId,
        amountPaise: a.amountPaise,
        type: a.type,
        reason: a.reason,
      }));

    const states = computeLedgerInterest(creditEntries, paymentEvents, waiverEvents, todayIST());
    for (const st of states) {
      map.set(st.entryId, st);
    }
    return map;
  }, [party, partyTxs, adjustments, book.defaultPolicy]);

  const partyMessageLogs = useMemo(
    () =>
      auditLogs
        .filter(
          (l) =>
            l.entityId === id &&
            (l.action === 'MESSAGE_OPENED' ||
              l.action === 'MESSAGE_SENT' ||
              l.action === 'REMINDER_SENT')
        )
        .slice(0, 5),
    [auditLogs, id]
  );

  const effectiveUpiId = resolveUpiId(book.upiId);
  const qrAmountPaise = Math.max(0, Math.round((Number(qrAmountRs) || 0) * 100));
  const upiDeepLink = useMemo(
    () =>
      buildUpiDeepLink({
        upiId: effectiveUpiId,
        shopName: SHOP_DISPLAY_NAME,
        amountPaise: qrAmountPaise,
        note: `Udhaar - ${party?.name ?? 'Customer'}`,
      }),
    [effectiveUpiId, qrAmountPaise, party?.name]
  );

  useEffect(() => {
    if (!requestMoneyModal || !upiDeepLink) return;
    let active = true;
    import('qrcode')
      .then((mod) => mod.default.toDataURL(upiDeepLink, { width: 280, margin: 2 }))
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [requestMoneyModal, upiDeepLink]);

  const balance = party ? getPartyBalance(party.id) : null;

  if (!party || !balance) {
    return (
      <div className="p-6 text-center">
        <p className="text-slate-600 mb-4">Party nahi mili.</p>
        <button
          onClick={() => router.push('/')}
          className="px-4 py-2 bg-teal-700 text-white rounded-lg text-sm"
        >
          Wapas Home
        </button>
      </div>
    );
  }

  const effectivePolicy = resolvePartyPolicy(book.defaultPolicy, party.interestOverride);
  const newAmountPaise = Math.round((Number(amountRs) || 0) * 100);
  const wouldExceedLimit =
    entryModal === 'gave' &&
    party.type === 'customer' &&
    party.creditLimitPaise !== undefined &&
    party.creditLimitPaise > 0 &&
    balance.totalDuePaise + newAmountPaise > party.creditLimitPaise;

  const evaluateCalcExpr = (raw: string): number | null => {
    const normalized = raw.replace(/×/g, '*').replace(/÷/g, '/').replace(/\s+/g, '');
    const cleaned = normalized.replace(/[^0-9.+\-*/%]/g, '');
    if (!cleaned) return null;
    const tokens = cleaned.match(/(\d+(?:\.\d+)?%|[+\-*/]|\d+(?:\.\d+)?)/g);
    if (!tokens || tokens.length === 0) return null;
    const values: number[] = [];
    const ops: string[] = [];
    const applyOp = () => {
      const b = values.pop();
      const a = values.pop();
      const op = ops.pop();
      if (a === undefined || b === undefined || !op) return;
      if (op === '+') values.push(a + b);
      else if (op === '-') values.push(a - b);
      else if (op === '*') values.push(a * b);
      else if (op === '/') values.push(b === 0 ? a : a / b);
    };
    const prec = (op: string) => (op === '*' || op === '/' ? 2 : 1);
    for (const tok of tokens) {
      if (tok.endsWith('%')) {
        const pct = Number(tok.slice(0, -1));
        if (!Number.isFinite(pct)) return null;
        const prevOp = ops[ops.length - 1];
        const base = values[values.length - 1];
        if ((prevOp === '+' || prevOp === '-') && base !== undefined) {
          values.push((base * pct) / 100);
        } else {
          values.push(pct / 100);
        }
      } else if (/^\d/.test(tok)) {
        values.push(Number(tok));
      } else {
        while (ops.length > 0 && prec(ops[ops.length - 1]) >= prec(tok)) {
          applyOp();
        }
        ops.push(tok);
      }
    }
    while (ops.length > 0) applyOp();
    if (values.length !== 1 || !Number.isFinite(values[0])) return null;
    return Math.max(0, Math.round(values[0] * 100) / 100);
  };

  const handleCalcInput = (nextExpr: string) => {
    setCalcExpr(nextExpr);
    if (nextExpr === '') {
      setAmountRs('');
      return;
    }
    const evalCandidate = nextExpr.replace(/[+\-*/×÷]+$/, '');
    if (!evalCandidate) {
      setAmountRs('');
      return;
    }
    const val = evaluateCalcExpr(evalCandidate);
    if (val !== null) {
      setAmountRs(String(val));
    }
  };

  const handleTextFocus = () => {
    if (noteBlurTimerRef.current) {
      clearTimeout(noteBlurTimerRef.current);
      noteBlurTimerRef.current = null;
    }
    setIsNoteFocused(true);
  };

  const handleTextBlur = () => {
    if (noteBlurTimerRef.current) clearTimeout(noteBlurTimerRef.current);
    // Slight delay keeps SAVE button stationary during the tap/click so 1 tap submits immediately
    noteBlurTimerRef.current = setTimeout(() => {
      setIsNoteFocused(false);
    }, 180);
  };

  const openEntryModal = (dir: 'gave' | 'got') => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (noteBlurTimerRef.current) {
      clearTimeout(noteBlurTimerRef.current);
      noteBlurTimerRef.current = null;
    }
    savingEntryRef.current = false;
    setIsSavingEntry(false);
    setSendWa(useUdhaarStore.getState().autoSendMessage);
    setCalcExpr('');
    setCalcMemory(0);
    setIsNoteFocused(false);
    setAmountRs('');
    setNote('');
    setBillPhotoUrl(undefined);
    setVoiceNoteUrl(undefined);
    if (dir === 'got') {
      setPaymentMode('cash');
    }
    setLimitConfirmed(false);
    setEntryModal(dir);
  };

  const handleSaveEntry = (e: React.FormEvent) => {
    e.preventDefault();
    if (savingEntryRef.current) return;
    const fallbackEval = calcExpr
      ? evaluateCalcExpr(calcExpr.replace(/[+\-*/×÷]+$/, ''))
      : null;
    const resolvedAmountPaise =
      newAmountPaise > 0
        ? newAmountPaise
        : fallbackEval
        ? Math.round(fallbackEval * 100)
        : 0;
    if (!entryModal || resolvedAmountPaise <= 0) return;
    if (wouldExceedLimit && !limitConfirmed) return;

    savingEntryRef.current = true;
    setIsSavingEntry(true);

    const direction = entryModal;
    const tx = addTransaction({
      bookId: book.id,
      partyId: party.id,
      direction,
      amountPaise: resolvedAmountPaise,
      entryDate,
      note: note.trim() || undefined,
      billPhotoUrl,
      voiceNoteUrl,
      paymentMode: direction === 'got' ? paymentMode : undefined,
    });

    setNoPhoneNotice(null);
    if (sendWa) {
      const hasPhone = Boolean(party.phone?.replace(/\D/g, ''));
      if (!hasPhone) {
        setNoPhoneNotice('Message skip ho gaya: is party ka number nahi hai.');
      } else {
        const updatedBalance = useUdhaarStore.getState().getPartyBalance(party.id).totalDuePaise;
        const msg = buildEntryMessage({
          language: party.messageLanguage ?? 'hinglish',
          partyName: party.name,
          direction,
          amountPaise: tx.amountPaise,
          balancePaise: updatedBalance,
          upiId: effectiveUpiId,
        });
        const url =
          messageChannel === 'sms'
            ? buildSmsUrl(party.phone, msg)
            : buildWhatsAppUrl(party.phone, msg);
        logReminder(book.id, party.id, party.name, messageChannel, 'entry');
        setLastReceipt({ url, channel: messageChannel });
        if (messageChannel === 'sms') {
          window.location.href = url;
        } else {
          window.open(url, '_blank', 'noopener,noreferrer');
        }
      }
    }

    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      setAmountRs('');
      setCalcExpr('');
      setCalcMemory(0);
      setIsNoteFocused(false);
      setNote('');
      setBillPhotoUrl(undefined);
      setVoiceNoteUrl(undefined);
      setLimitConfirmed(false);
      setLimitOverrideReason('');
      setEntryModal(null);
      setIsSavingEntry(false);
      savingEntryRef.current = false;
    }, 180);
  };

  const handleSaveWaiver = (e: React.FormEvent) => {
    e.preventDefault();
    const paise = Math.round((Number(waiverRs) || 0) * 100);
    const firstOpenCredit = partyTxs.find((t) => !t.isVoid && t.direction === 'gave');
    if (paise <= 0 || !waiverReason.trim() || !firstOpenCredit) return;

    addWaiver({
      bookId: book.id,
      partyId: party.id,
      transactionId: firstOpenCredit.id,
      type: 'waiver',
      amountPaise: paise,
      date: todayIST(),
      reason: waiverReason.trim(),
      createdBy: 'Shivam (Owner)',
    });

    setWaiverRs('');
    setWaiverReason('');
    setWaiverModal(false);
  };

  const openReminderModal = () => {
    const lang: MessageLanguage = party.messageLanguage ?? 'hinglish';
    setReminderLang(lang);
    setReminderDraft(
      buildReminderMessage({
        language: lang,
        partyName: party.name,
        balancePaise: balance.totalDuePaise,
        upiId: effectiveUpiId,
      })
    );
    setReminderModal(true);
  };

  const openRequestMoneyModal = () => {
    setQrAmountRs(balance.totalDuePaise > 0 ? String(balance.totalDuePaise / 100) : '');
    setCopiedUpi(false);
    setRequestMoneyModal(true);
  };

  const handleDownloadLedgerPdf = async () => {
    const [{ jsPDF }, { default: autoTable }] = await Promise.all([
      import('jspdf'),
      import('jspdf-autotable'),
    ]);
    const safeName = party.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'party';
    const formatRsAscii = (paise: number) => {
      const isNeg = paise < 0;
      const abs = Math.abs(paise) / 100;
      const formatted = abs.toLocaleString('en-IN', {
        minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
        maximumFractionDigits: 2,
      });
      return `${isNeg ? '-' : ''}Rs. ${formatted}`;
    };

    const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    doc.setFontSize(18);
    doc.text(SHOP_DISPLAY_NAME, 40, 44);
    doc.setFontSize(11);
    doc.text(`Ledger Statement - ${party.name}`, 40, 64);
    if (party.phone) {
      doc.text(`Phone: ${party.phone}`, 40, 80);
    }
    doc.text(`Date: ${formatDateIN(todayIST())}`, 420, 44);
    doc.setFontSize(12);
    doc.text(`Balance: ${formatRsAscii(balance.totalDuePaise)}`, 420, 64);

    autoTable(doc, {
      startY: 100,
      head: [['Date & Time', 'Entry', 'Note', 'Amount', 'Balance', 'Mode', 'Status']],
      body: runningLedgerRows.map(({ tx, balancePaise }) => [
        `${formatDateIN(tx.entryDate)}${tx.createdAt ? `, ${formatTimeIN(tx.createdAt)}` : ''}`,
        tx.direction === 'gave' ? 'Maine Diya' : 'Maine Liya',
        tx.note ?? '-',
        formatRsAscii(tx.amountPaise),
        formatRsAscii(balancePaise),
        tx.paymentMode ? tx.paymentMode.toUpperCase() : '-',
        tx.isVoid ? 'Voided' : 'Active',
      ]),
      styles: { fontSize: 9, cellPadding: 5 },
      headStyles: { fillColor: [15, 118, 110] },
    });

    const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 140;
    doc.setFontSize(9);
    doc.setTextColor(100);
    doc.text(MESSAGE_FOOTER, 40, finalY + 24);
    doc.save(`${safeName}-ledger-${todayIST()}.pdf`);
  };

  const handleDownloadLedgerCsv = () => {
    const rows = [
      ['Shop', SHOP_DISPLAY_NAME, 'Party', party.name, 'Phone', party.phone || ''],
      ['Naam', 'Date', 'Time', 'Entry', 'Note', 'Amount (Rs)', 'Balance (Rs)', 'Mode', 'Status'],
      ...runningLedgerRows.map(({ tx, balancePaise }) => [
        party.name,
        tx.entryDate,
        formatTimeIN(tx.createdAt),
        tx.direction === 'gave' ? 'Maine Diya' : 'Maine Liya',
        tx.note ?? '',
        (tx.amountPaise / 100).toFixed(2),
        (balancePaise / 100).toFixed(2),
        tx.paymentMode ?? '-',
        tx.isVoid ? 'Voided' : 'Active',
      ]),
    ];
    const csv =
      '\uFEFF' +
      rows
        .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
        .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.style.display = 'none';
    const safeName = party.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'party';
    a.download = `${safeName}-ledger-${todayIST()}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="flex flex-col min-h-screen bg-slate-50 pb-56">
      {/* Print-only PDF Statement Header & Table */}
      <div className="hidden print:block p-6 text-slate-900 bg-white">
        <div className="flex items-start justify-between border-b border-slate-300 pb-3 mb-4">
          <div>
            <h1 className="text-xl font-extrabold">{SHOP_DISPLAY_NAME}</h1>
            <p className="text-xs text-slate-600">Ledger Statement — {party.name}</p>
            {party.phone && <p className="text-xs text-slate-600">Phone: {party.phone}</p>}
          </div>
          <div className="text-right text-xs">
            <p>Date: {formatDateIN(todayIST())}</p>
            <p className="font-bold text-sm mt-1">Balance: {formatRupees(balance.totalDuePaise)}</p>
          </div>
        </div>
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className="border-b border-slate-300 text-left">
              <th className="py-1.5">Date</th>
              <th className="py-1.5">Entry</th>
              <th className="py-1.5">Note</th>
              <th className="py-1.5 text-right">Amount</th>
              <th className="py-1.5 text-right">Balance</th>
            </tr>
          </thead>
          <tbody>
            {runningLedgerRows.map(({ tx, balancePaise }) => (
              <tr key={tx.id} className={`border-b border-slate-200 ${tx.isVoid ? 'line-through text-slate-400' : ''}`}>
                <td className="py-1.5">
                  {formatDateIN(tx.entryDate)}
                  {tx.createdAt ? ` • ${formatTimeIN(tx.createdAt)}` : ''}
                </td>
                <td className="py-1.5">{tx.direction === 'gave' ? 'Maine Diya' : 'Maine Liya'}</td>
                <td className="py-1.5">{tx.note ?? '-'}</td>
                <td className="py-1.5 text-right">{formatRupees(tx.amountPaise)}</td>
                <td className="py-1.5 text-right">{formatRupees(balancePaise)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-[11px] text-slate-500 mt-6">{MESSAGE_FOOTER}</p>
      </div>

      {/* Top Bar */}
      <header className={`text-white px-4 pt-4 pb-5 rounded-b-2xl shadow-sm print:hidden ${balance.isOverdue ? 'bg-rose-700' : 'bg-teal-700'}`}>
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2.5">
            <Link href="/" className="p-1.5 -ml-1.5 rounded-lg hover:bg-black/15">
              <ArrowLeft className="h-5 w-5" />
            </Link>
            <div>
              <h1 className="font-bold text-base leading-tight">{party.name}</h1>
              <p className="text-xs text-white/85">
                {party.phone || 'No phone'}
                {party.dueDate && balance.totalDuePaise > 0 && (
                  <span className="ml-1.5">• Due: {formatDateIN(party.dueDate)}</span>
                )}
                {(syncStatus === 'offline' || syncStatus === 'syncing' || pendingSyncCount > 0) && (
                  <span className="ml-2 inline-block px-1.5 py-0.5 rounded bg-amber-400/90 text-slate-900 text-[10px] font-bold">
                    {syncStatus === 'offline' ? 'Offline' : syncStatus === 'syncing' ? 'Syncing' : 'Pending'} · {pendingSyncCount} pending
                  </span>
                )}
              </p>
              {(party.address || party.gstin) && (
                <p className="text-[10px] text-white/75">
                  {[party.address, party.gstin ? `GSTIN: ${party.gstin}` : ''].filter(Boolean).join(' • ')}
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => {
                savingPartyEditRef.current = false;
                setIsSavingPartyEdit(false);
                setEpName(party.name);
                setEpPhone(party.phone);
                setEpAddress(party.address ?? '');
                setEpGstin(party.gstin ?? '');
                setEpDueDate(party.dueDate ?? '');
                setEpLimit(party.creditLimitPaise ? String(party.creditLimitPaise / 100) : '');
                setEpInterest(effectivePolicy.interestEnabled);
                setEpGraceDays(String(effectivePolicy.graceValue));
                setEpRatePercent(String(effectivePolicy.ratePercent));
                setEpLang(party.messageLanguage ?? 'hinglish');
                setEditPartyModal(true);
              }}
              className="p-2 bg-black/20 rounded-lg hover:bg-black/30"
              title="Edit Party"
            >
              <Pencil className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleDownloadLedgerPdf}
              className="p-2 bg-teal-800/70 rounded-lg hover:bg-teal-800"
              title="Download PDF Statement"
            >
              <Printer className="h-4 w-4" />
            </button>
            <a
              href={`tel:${party.phone}`}
              className="p-2 bg-teal-800/70 rounded-lg hover:bg-teal-800"
              title="Call"
            >
              <Phone className="h-4 w-4" />
            </a>
            <Link
              href={`/c/${party.publicToken}`}
              className="p-2 bg-teal-800/70 rounded-lg hover:bg-teal-800"
              title="Customer View Link"
            >
              <Share2 className="h-4 w-4" />
            </Link>
          </div>
        </div>

        {/* Balance Card + Green/Yellow/Red Credit Decision Banner */}
        <div className="bg-white text-slate-900 rounded-xl p-3.5 shadow-sm">
          {party.type === 'customer' && (() => {
            const trust = computeTrustScore(party, transactions, balance);
            const bannerStyle =
              trust.signalColor === 'green'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : trust.signalColor === 'yellow'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-rose-50 border-rose-200 text-rose-900';
            const dotStyle =
              trust.signalColor === 'green'
                ? 'bg-emerald-600'
                : trust.signalColor === 'yellow'
                ? 'bg-amber-500'
                : 'bg-rose-600';
            return (
              <div className={`mb-3 p-2.5 rounded-xl border ${bannerStyle}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-extrabold">
                    <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${dotStyle}`} />
                    <span>{trust.signalTitle}</span>
                  </div>
                  <span className="text-[10px] font-bold opacity-80">Score {trust.score}/100</span>
                </div>
                <div className="text-[11px] opacity-90 mt-0.5">
                  {trust.signalSubtitle}
                  {trust.daysSinceLastPayment !== null ? ` • ${trust.daysSinceLastPayment}d se payment nahi` : ''}
                </div>
              </div>
            );
          })()}

          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-600 font-bold">
                {party.type === 'customer' ? 'Baaki Balance (Paise Lene Hain)' : 'Baaki Balance (Dena Hai)'}
              </div>
              <div
                className={`text-3xl font-extrabold tracking-tight ${
                  balance.totalDuePaise === 0
                    ? 'text-slate-600'
                    : party.type === 'customer'
                    ? 'text-rose-600'
                    : 'text-emerald-600'
                }`}
              >
                {formatRupees(balance.totalDuePaise)}
              </div>
            </div>
            <div className="text-right text-xs space-y-0.5">
              <div className="text-slate-600">
                Principal: <span className="font-semibold">{formatRupees(balance.principalPaise)}</span>
              </div>
              <div className="text-amber-700">
                Byaaj: <span className="font-semibold">{formatRupees(balance.interestPaise)}</span>
              </div>
            </div>
          </div>

          {/* Primary 2 Big Entry Buttons right on top for 2-tap payments */}
          <div className="mt-3 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => openEntryModal('gave')}
              className="py-3 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-extrabold text-sm shadow-sm active:scale-[0.98]"
            >
              Paise Diye (You Gave)
            </button>
            <button
              type="button"
              onClick={() => openEntryModal('got')}
              className="py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-extrabold text-sm shadow-sm active:scale-[0.98]"
            >
              Paise Mile (You Got)
            </button>
          </div>

          <div className="mt-2.5 pt-2.5 border-t border-slate-100 grid grid-cols-2 gap-2">
            <button
              onClick={openReminderModal}
              className="flex items-center justify-center gap-1.5 py-2 bg-emerald-50 text-emerald-700 rounded-lg text-xs font-semibold hover:bg-emerald-100"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              Send Reminder
            </button>
            <button
              onClick={openRequestMoneyModal}
              className="flex items-center justify-center gap-1.5 py-2 bg-slate-900 text-white rounded-lg text-xs font-semibold hover:bg-slate-800"
            >
              <QrCode className="h-3.5 w-3.5" />
              Request Money
            </button>
          </div>
          {balance.interestPaise > 0 && (
            <button
              onClick={() => setWaiverModal(true)}
              className="mt-2 w-full flex items-center justify-center gap-1 px-3 py-1.5 bg-amber-50 text-amber-800 rounded-lg text-xs font-semibold hover:bg-amber-100"
            >
              <Percent className="h-3.5 w-3.5" />
              Waive Byaaj
            </button>
          )}

          {party.type === 'customer' && (() => {
            const trust = computeTrustScore(party, transactions, balance);
            return (
              <div className="mt-2.5 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px]">
                <div>
                  <span
                    className={`px-1.5 py-0.5 rounded font-semibold ${
                      trust.label === 'Trusted'
                        ? 'bg-emerald-100 text-emerald-800'
                        : trust.label === 'Average'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    {trust.label} ({trust.score}/100)
                  </span>
                  <span className="text-slate-500 ml-1.5">
                    Safe limit:{' '}
                    {party.creditLimitPaise && party.creditLimitPaise > 0
                      ? formatRupees(party.creditLimitPaise)
                      : 'Set nahi'}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <span className="text-slate-500">Promise:</span>
                  <PromiseDateInput
                    value={party.promiseDate || ''}
                    onSave={(next) => setPromiseDate(party.id, next)}
                    ariaLabel={`Promise date for ${party.name}`}
                    className="border border-slate-200 rounded px-1.5 py-0.5 text-[11px] bg-slate-50"
                  />
                </div>
              </div>
            );
          })()}
        </div>
      </header>

      {/* No phone notice */}
      {noPhoneNotice && (
        <div className="mx-4 mt-3 p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-center justify-between gap-2 print:hidden">
          <span className="text-xs font-medium text-amber-900">{noPhoneNotice}</span>
          <button onClick={() => setNoPhoneNotice(null)} className="text-amber-700 p-0.5">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Ready Message Banner after Entry */}
      {lastReceipt && (
        <div className="mx-4 mt-3 p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between gap-2 print:hidden">
          <div className="flex items-center gap-2 text-xs text-emerald-900">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>
              Entry save ho gayi! {lastReceipt.channel === 'sms' ? 'SMS' : 'WhatsApp'} message ready:
            </span>
          </div>
          <a
            href={lastReceipt.url}
            target={lastReceipt.channel === 'whatsapp' ? '_blank' : undefined}
            rel={lastReceipt.channel === 'whatsapp' ? 'noopener noreferrer' : undefined}
            onClick={() => setLastReceipt(null)}
            className="px-3 py-1.5 bg-emerald-600 text-white rounded-lg text-xs font-semibold shrink-0"
          >
            Send {lastReceipt.channel === 'sms' ? 'SMS' : 'WhatsApp'}
          </a>
        </div>
      )}

      {/* Entries List */}
      <div className="px-4 pt-4 space-y-2.5 flex-1 print:hidden">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Ledger History ({partyTxs.length})
          </h2>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleDownloadLedgerPdf}
              className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Printer className="h-3 w-3" />
              PDF
            </button>
            <button
              type="button"
              onClick={handleDownloadLedgerCsv}
              className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50"
            >
              <FileSpreadsheet className="h-3 w-3" />
              Excel
            </button>
          </div>
        </div>
        {partyTxs.slice(0, visibleTxCount).map((tx) => (
          <div
            key={tx.id}
            className={`bg-white p-3.5 rounded-xl border ${
              tx.isVoid ? 'border-slate-200 opacity-55' : 'border-slate-200'
            }`}
          >
            <div className="flex items-start justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <span
                    className={`text-xs font-bold px-2 py-0.5 rounded ${
                      tx.direction === 'gave'
                        ? 'bg-rose-50 text-rose-700'
                        : 'bg-emerald-50 text-emerald-700'
                    }`}
                  >
                    {tx.direction === 'gave' ? 'Paise Diye' : 'Paise Mile'}
                  </span>
                  <span className="text-xs text-slate-500">
                    {formatDateIN(tx.entryDate)}
                    {tx.createdAt ? ` • ${formatTimeIN(tx.createdAt)}` : ''}
                  </span>
                  {tx.paymentMode && (
                    <span className="text-[10px] bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded font-semibold uppercase">
                      {tx.paymentMode}
                    </span>
                  )}
                  {tx.isVoid && (
                    <span className="text-[10px] bg-slate-200 text-slate-700 px-1.5 py-0.5 rounded font-semibold">
                      VOIDED
                    </span>
                  )}
                </div>
                {tx.note && <p className="text-xs text-slate-700 mt-1.5">{tx.note}</p>}
                {tx.billPhotoUrl && (
                  tx.billPhotoUrl.startsWith('data:application/pdf') ? (
                    <a
                      href={tx.billPhotoUrl}
                      download={`bill-${tx.entryDate}.pdf`}
                      className="inline-flex items-center gap-1 mt-1.5 px-2 py-1 bg-slate-100 hover:bg-slate-200 rounded-lg text-[11px] font-semibold text-teal-800 border border-slate-200"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      Bill PDF
                    </a>
                  ) : (
                    <a
                      href={tx.billPhotoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-block mt-1.5"
                    >
                      <img
                        src={tx.billPhotoUrl}
                        alt="Bill photo"
                        className="h-14 w-14 object-cover rounded-lg border border-slate-200"
                      />
                    </a>
                  )
                )}
                {tx.voiceNoteUrl && (
                  <audio controls src={tx.voiceNoteUrl} className="mt-1.5 h-8 w-48" />
                )}
                {tx.direction === 'gave' && !tx.isVoid && (() => {
                  const st = entryInterestMap.get(tx.id);
                  const effTxPolicy = resolveEffectiveTxPolicy(tx, book.defaultPolicy, party.interestOverride);
                  const effGraceTill = tx.isOpeningBalance
                    ? computeInterestFreeTill(tx.entryDate, tx.dueDate, effTxPolicy)
                    : tx.interestFreeTill;
                  return (
                    <div className="text-[11px] text-slate-500 mt-1 space-y-0.5">
                      <p>
                        {tx.isImported || effTxPolicy._isImported ? (
                          <span className="text-slate-500 font-medium">Imported • 0% byaaj</span>
                        ) : (
                          <>
                            Grace till: {formatDateIN(effGraceTill)} •{' '}
                            {effTxPolicy.interestEnabled
                              ? `${effTxPolicy.ratePercent}%/${effTxPolicy.ratePeriod === 'monthly' ? 'mo' : 'yr'}`
                              : '0%'}
                          </>
                        )}
                      </p>
                      {st && (
                        <p className="font-medium text-slate-700">
                          {st.outstandingPrincipalPaise === 0 && st.netInterestPaise === 0 ? (
                            <span className="text-emerald-700">Settled / Clear ✓</span>
                          ) : (
                            <>
                              Principal: <span className="font-semibold">{formatRupees(st.outstandingPrincipalPaise)}</span>
                              {' • '}
                              Interest: <span className={st.netInterestPaise > 0 ? 'font-semibold text-amber-700' : ''}>{formatRupees(st.netInterestPaise)}</span>
                            </>
                          )}
                        </p>
                      )}
                    </div>
                  );
                })()}
                {tx.isVoid && tx.voidReason && (
                  <p className="text-[11px] text-rose-600 mt-1">Void reason: {tx.voidReason}</p>
                )}
              </div>

              <div className="text-right">
                <div
                  className={`font-bold text-sm ${
                    tx.isVoid
                      ? 'line-through text-slate-400'
                      : tx.direction === 'gave'
                      ? 'text-rose-600'
                      : 'text-emerald-600'
                  }`}
                >
                  {formatRupees(tx.amountPaise)}
                </div>
                {!tx.isVoid && (
                  <div className="text-[10px] text-slate-500 font-medium">
                    Baaki: {formatRupees(runningBalanceMap.get(tx.id) ?? 0)}
                  </div>
                )}
                {!tx.isVoid ? (
                  <div className="mt-1 flex items-center justify-end gap-1">
                    <button
                      onClick={() => {
                        savingEditRef.current = false;
                        setIsSavingEdit(false);
                        setEditingTxId(tx.id);
                        setEditAmountRs(String(tx.amountPaise / 100));
                        setEditDate(tx.entryDate);
                        setEditNote(tx.note ?? '');
                        setEditBillPhotoUrl(tx.billPhotoUrl);
                      }}
                      className="text-slate-400 hover:text-teal-700 p-1"
                      title="Edit entry"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => {
                        setVoidingTxId(tx.id);
                        setVoidReasonInput('');
                      }}
                      className="text-slate-400 hover:text-rose-600 p-1"
                      title="Void entry"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="mt-1 flex items-center justify-end gap-1.5">
                    <button
                      onClick={() => restoreTransaction(tx.id)}
                      className="px-2 py-0.5 text-[11px] font-semibold bg-teal-50 text-teal-700 rounded hover:bg-teal-100"
                    >
                      Restore
                    </button>
                    <button
                      onClick={() => setDeletingTxId(tx.id)}
                      className="px-2 py-0.5 text-[11px] font-semibold bg-rose-50 text-rose-700 rounded hover:bg-rose-100"
                    >
                      Delete
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        ))}
        {partyTxs.length > visibleTxCount && (
          <button
            type="button"
            onClick={() =>
              setVisibleTxState({
                partyId: id,
                count: visibleTxCount + 50,
              })
            }
            className="w-full py-2.5 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl text-xs font-bold text-slate-700"
          >
            Aur Entries Dikhayein (+{Math.min(50, partyTxs.length - visibleTxCount)} • Baaki {partyTxs.length - visibleTxCount})
          </button>
        )}
      </div>

      {/* Party Message / Reminder Audit Log */}
      {partyMessageLogs.length > 0 && (
        <div className="mx-4 mt-4 bg-white p-3.5 rounded-xl border border-slate-200 space-y-2 print:hidden">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Message / Reminder History
          </h3>
          {partyMessageLogs.map((l) => (
            <div key={l.id} className="text-[11px] text-slate-600 flex flex-col items-start gap-1.5 border-b border-slate-100 last:border-b-0 pb-2 last:pb-0">
              <div className="w-full">
                <div className="break-words">{l.details}</div>
                <div className="text-[10px] text-slate-400">
                  {new Date(l.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
                </div>
              </div>
              {l.action === 'MESSAGE_OPENED' ? (
                <button
                  type="button"
                  onClick={() => confirmMessageSent(l.id)}
                  className="px-2.5 py-1 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-semibold hover:bg-emerald-100"
                >
                  Confirm Sent
                </button>
              ) : (
                <span className="text-[10px] font-semibold text-emerald-700">Sent ✓</span>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="h-36 shrink-0 print:hidden" aria-hidden="true" />

      {/* Bottom Action Bar: Paise Diye / Paise Mile (leaves right slot for Glodu) */}
      <div className="fixed bottom-0 left-1/2 z-40 w-full max-w-md -translate-x-1/2 bg-white border-t border-slate-200 pl-3 pr-20 py-2.5 grid grid-cols-2 gap-2.5 print:hidden">
        <button
          onClick={() => openEntryModal('gave')}
          className="py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-extrabold text-[13px] shadow-sm active:scale-[0.98] leading-tight"
        >
          <div>Paise Diye</div>
          <div className="text-[11px] font-semibold text-rose-100">(You Gave)</div>
        </button>
        <button
          onClick={() => openEntryModal('got')}
          className="py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-extrabold text-[13px] shadow-sm active:scale-[0.98] leading-tight"
        >
          <div>Paise Mile</div>
          <div className="text-[11px] font-semibold text-emerald-100">(You Got)</div>
        </button>
      </div>

      {/* Full-Screen Khatabook Mobile Entry Form + Sticky Save & Calculator Keypad */}
      {entryModal && (() => {
        const liveTitleRupees =
          newAmountPaise > 0
            ? (newAmountPaise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })
            : '0';
        const isGave = entryModal === 'gave';
        const canSaveEntry = newAmountPaise > 0 && (!wouldExceedLimit || limitConfirmed);
        const hasOperator = /[+\-*/×÷%]/.test(calcExpr);

        const handleBillUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
          const file = e.target.files?.[0];
          if (!file) return;
          const reader = new FileReader();
          reader.onload = () => setBillPhotoUrl(reader.result as string);
          reader.readAsDataURL(file);
        };

        const appendCalcKey = (key: string) => {
          if (key === 'C') {
            if (calcExpr === '' && amountRs === '') {
              setCalcMemory(0);
            } else {
              handleCalcInput('');
            }
            return;
          }
          if (key === 'M+') {
            const val = Number(amountRs) || 0;
            setCalcMemory((m) => Math.round((m + val) * 100) / 100);
            return;
          }
          if (key === 'M-') {
            const val = Number(amountRs) || 0;
            setCalcMemory((m) => Math.round((m - val) * 100) / 100);
            return;
          }
          if (key === 'BACK') {
            const base = calcExpr || amountRs;
            handleCalcInput(base.slice(0, -1));
            return;
          }
          if (key === '=') {
            const total = evaluateCalcExpr((calcExpr || amountRs).replace(/[+\-*/×÷]+$/, ''));
            if (total !== null) {
              setCalcExpr(String(total));
              setAmountRs(String(total));
            }
            return;
          }
          const current = calcExpr || amountRs;
          const isOp = ['+', '-', '×', '÷'].includes(key);
          if (isOp) {
            if (!current) return;
            if (/[+\-*/×÷]$/.test(current)) {
              handleCalcInput(current.slice(0, -1) + key);
              return;
            }
          }
          handleCalcInput(current + key);
        };

        return (
          <div className="fixed inset-0 z-50 flex justify-center bg-slate-50">
            <form
              onSubmit={handleSaveEntry}
              className="w-full max-w-md h-[100dvh] flex flex-col bg-slate-50 overflow-hidden"
            >
              {/* Top Title Header */}
              <div className="shrink-0 bg-white border-b border-slate-200 px-3.5 py-2.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEntryModal(null)}
                  className="p-1.5 -ml-1 rounded-lg hover:bg-slate-100 text-slate-700 shrink-0"
                  aria-label="Back"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <h2
                  className={`text-base font-extrabold truncate flex-1 ${
                    isGave ? 'text-rose-700' : 'text-emerald-700'
                  }`}
                >
                  {isGave
                    ? `Paise Diye ₹ ${liveTitleRupees} ko ${party.name}`
                    : `Paise Mile ₹ ${liveTitleRupees} se ${party.name}`}
                </h2>
              </div>

              {/* Upper Form Fields (Broader touch targets, fits cleanly on 1 screen) */}
              <div className="flex-1 min-h-0 overflow-y-auto px-3 py-2.5 space-y-2">
                {/* Big Amount Box */}
                <div className="bg-white border-2 border-slate-200 focus-within:border-teal-600 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 shadow-2xs">
                  <span
                    className={`text-[26px] leading-none font-extrabold shrink-0 ${
                      isGave ? 'text-rose-600' : 'text-emerald-600'
                    }`}
                  >
                    ₹
                  </span>
                  <input
                    type="text"
                    inputMode="none"
                    value={calcExpr || amountRs}
                    onChange={(e) => {
                      const val = e.target.value.replace(/[^0-9.+\-*/×÷%]/g, '');
                      handleCalcInput(val);
                    }}
                    placeholder="0"
                    aria-label="Amount in Rupees"
                    className={`flex-1 min-w-0 bg-transparent text-[26px] leading-none font-extrabold tracking-tight focus:outline-none ${
                      isGave ? 'text-rose-700' : 'text-emerald-700'
                    }`}
                  />
                  <div className="flex items-center gap-1.5 shrink-0">
                    {hasOperator && newAmountPaise > 0 && (
                      <span className="text-xs font-extrabold text-teal-700 bg-teal-50 px-2 py-0.5 rounded-md">
                        = ₹{liveTitleRupees}
                      </span>
                    )}
                    {calcMemory !== 0 && (
                      <button
                        type="button"
                        onClick={() => handleCalcInput(String(Math.max(0, calcMemory)))}
                        className="text-[11px] font-bold bg-amber-100 text-amber-900 px-2 py-1 rounded"
                        title="Recall Memory"
                      >
                        M:{calcMemory}
                      </button>
                    )}
                  </div>
                </div>

                {/* Payment Mode & Poora Baaki quick row for Paise Mile */}
                {!isGave && (
                  <div className="flex items-center justify-between gap-2">
                    <div className="grid grid-cols-3 gap-1.5 flex-1">
                      {(['cash', 'upi', 'bank'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setPaymentMode(m)}
                          className={`py-2 rounded-xl text-xs font-bold uppercase border ${
                            paymentMode === m
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'bg-white border-slate-200 text-slate-700'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                    {balance.totalDuePaise > 0 && (
                      <button
                        type="button"
                        onClick={() => handleCalcInput(String(balance.totalDuePaise / 100))}
                        className="px-3 py-2 bg-emerald-50 border border-emerald-300 text-emerald-800 rounded-xl text-xs font-bold shrink-0"
                      >
                        Poora {formatRupees(balance.totalDuePaise)}
                      </button>
                    )}
                  </div>
                )}

                {wouldExceedLimit && (
                  <div className="bg-rose-50 border border-rose-300 p-2 rounded-xl space-y-1">
                    <div className="flex items-start gap-1.5 text-[11px] font-bold text-rose-800">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      <span>
                        Limit paar ho rahi hai! Pehle hi {formatRupees(balance.totalDuePaise)} baaki,
                        limit {formatRupees(party.creditLimitPaise!)}. Phir bhi entry karein?
                      </span>
                    </div>
                    <label className="flex items-center gap-2 text-[11px] font-bold text-rose-900 bg-white border border-rose-200 rounded-lg px-2 py-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={limitConfirmed}
                        onChange={(e) => setLimitConfirmed(e.target.checked)}
                        className="h-3.5 w-3.5 accent-rose-600"
                      />
                      <span>Haan, phir bhi entry karein</span>
                    </label>
                    <input
                      type="text"
                      value={limitOverrideReason}
                      onChange={(e) => setLimitOverrideReason(e.target.value)}
                      onFocus={handleTextFocus}
                      onBlur={handleTextBlur}
                      placeholder="Reason (optional)..."
                      className="w-full px-2 py-1 border border-rose-200 rounded-lg text-[11px] bg-white"
                    />
                  </div>
                )}

                {/* Note / Details + Voice Mic */}
                <div className="relative">
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    onFocus={handleTextFocus}
                    onBlur={handleTextBlur}
                    placeholder="Items, bill no., quantity"
                    aria-label="Note or description"
                    className="w-full pl-3.5 pr-11 py-2.5 bg-white border border-slate-300 rounded-xl text-sm font-medium focus:outline-none focus:border-teal-600"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      if (isRecording && mediaRecorder) {
                        mediaRecorder.stop();
                        setIsRecording(false);
                        return;
                      }
                      try {
                        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                        const mr = new MediaRecorder(stream);
                        const chunks: BlobPart[] = [];
                        mr.ondataavailable = (ev) => chunks.push(ev.data);
                        mr.onstop = () => {
                          const blob = new Blob(chunks, { type: 'audio/webm' });
                          const reader = new FileReader();
                          reader.onload = () => setVoiceNoteUrl(reader.result as string);
                          reader.readAsDataURL(blob);
                          stream.getTracks().forEach((t) => t.stop());
                        };
                        mr.start();
                        setMediaRecorder(mr);
                        setIsRecording(true);
                      } catch {
                        alert('Microphone permission nahi mili.');
                      }
                    }}
                    title="Voice Note"
                    className={`absolute right-1.5 top-1/2 -translate-y-1/2 p-2 rounded-lg ${
                      isRecording
                        ? 'bg-rose-100 text-rose-700'
                        : voiceNoteUrl
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'text-slate-500 hover:bg-slate-100'
                    }`}
                  >
                    {isRecording ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                  </button>
                </div>

                {/* Date + Bill Photo + PDF row */}
                <div className="grid grid-cols-12 gap-2">
                  <input
                    type="date"
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                    aria-label="Entry Date"
                    className="col-span-5 px-2.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-700"
                  />
                  <label className="col-span-4 flex items-center justify-center gap-1.5 px-2.5 py-2.5 bg-white border border-dashed border-slate-300 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
                    <Camera className="h-4 w-4 text-teal-700 shrink-0" />
                    <span className="truncate">
                      {billPhotoUrl && !billPhotoUrl.startsWith('data:application/pdf') ? 'Photo ✓' : 'Bill Photo'}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={handleBillUpload}
                    />
                  </label>
                  <label className="col-span-3 flex items-center justify-center gap-1.5 px-2.5 py-2.5 bg-white border border-dashed border-slate-300 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
                    <FileText className="h-4 w-4 text-teal-700 shrink-0" />
                    <span className="truncate">
                      {billPhotoUrl?.startsWith('data:application/pdf') ? 'PDF ✓' : 'PDF'}
                    </span>
                    <input
                      type="file"
                      accept="application/pdf,.pdf"
                      className="hidden"
                      onChange={handleBillUpload}
                    />
                  </label>
                </div>

                {billPhotoUrl && (
                  <div className="flex items-center justify-between bg-white border border-slate-200 rounded-xl px-2.5 py-1">
                    <div className="flex items-center gap-2">
                      {billPhotoUrl.startsWith('data:application/pdf') ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-800">
                          <FileText className="h-3.5 w-3.5" /> PDF Bill Attached ✓
                        </span>
                      ) : (
                        <>
                          <img
                            src={billPhotoUrl}
                            alt="Bill preview"
                            className="h-8 w-8 object-cover rounded border border-slate-200"
                          />
                          <span className="text-[11px] font-semibold text-emerald-700">Bill Photo ✓</span>
                        </>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setBillPhotoUrl(undefined)}
                      className="text-[11px] font-bold text-rose-600"
                    >
                      Hatayein
                    </button>
                  </div>
                )}

                {/* Message Option (Default ON) + WhatsApp / SMS (only shown when checked) */}
                <div className="bg-white border border-slate-200 rounded-xl px-3 py-2 flex items-center justify-between gap-2 min-h-[44px]">
                  <label className="flex items-center gap-2 text-[13px] font-bold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={sendWa}
                      onChange={(e) => setSendWa(e.target.checked)}
                      className="rounded accent-emerald-600 h-4 w-4 shrink-0"
                    />
                    <span>Message bhejein</span>
                  </label>
                  {sendWa && (
                    <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs shrink-0">
                      {(['whatsapp', 'sms'] as const).map((ch) => (
                        <button
                          key={ch}
                          type="button"
                          onClick={() => setMessageSettings({ autoSendMessage, messageChannel: ch })}
                          className={`px-3 py-1 rounded-md font-bold ${
                            messageChannel === ch
                              ? 'bg-emerald-600 text-white'
                              : 'text-slate-600'
                          }`}
                        >
                          {ch === 'whatsapp' ? 'WhatsApp' : 'SMS'}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Pinned Bottom SAVE Button + Built-in Khatabook Calculator Keypad */}
              <div className="shrink-0 bg-white border-t border-slate-200 px-3 pt-2.5 pb-2.5 space-y-2">
                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={!canSaveEntry || isSavingEntry}
                    onMouseDown={(e) => e.preventDefault()}
                    className={`flex-1 py-3 rounded-xl font-extrabold text-base transition-colors ${
                      !canSaveEntry || isSavingEntry
                        ? isGave
                          ? 'bg-rose-200 text-rose-500 cursor-not-allowed'
                          : 'bg-emerald-200 text-emerald-600 cursor-not-allowed'
                        : isGave
                        ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-sm'
                        : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm'
                    }`}
                  >
                    {isSavingEntry ? 'Save ho raha hai...' : 'SAVE'}
                  </button>
                  {isNoteFocused && (
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        if (noteBlurTimerRef.current) {
                          clearTimeout(noteBlurTimerRef.current);
                          noteBlurTimerRef.current = null;
                        }
                        setIsNoteFocused(false);
                        if (document.activeElement instanceof HTMLElement) {
                          document.activeElement.blur();
                        }
                      }}
                      className="px-3 py-3 rounded-xl border border-slate-300 bg-slate-100 text-slate-700 text-xs font-bold flex items-center gap-1.5 shrink-0"
                    >
                      <Calculator className="h-4 w-4" />
                      <span>Calc</span>
                    </button>
                  )}
                </div>

                {!isNoteFocused && (
                  <div className="space-y-1.5 select-none">
                    <div className="grid grid-cols-5 gap-1.5">
                      {[
                        { label: 'C', val: 'C', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
                        { label: 'M+', val: 'M+', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
                        { label: 'M-', val: 'M-', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
                        { label: '%', val: '%', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
                        { label: '⌫', val: 'BACK', cls: 'bg-slate-100 text-slate-800 border-slate-200' },
                      ].map((btn) => (
                        <button
                          key={btn.label}
                          type="button"
                          onClick={() => appendCalcKey(btn.val)}
                          className={`py-2 rounded-xl border text-xs sm:text-sm font-extrabold active:scale-95 ${btn.cls}`}
                        >
                          {btn.label}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-4 gap-1.5">
                      {[
                        '7', '8', '9', '÷',
                        '4', '5', '6', '×',
                        '1', '2', '3', '-',
                        '0', '.', '=', '+',
                      ].map((key) => {
                        const isOp = ['÷', '×', '-', '+'].includes(key);
                        const isEq = key === '=';
                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={() => appendCalcKey(key)}
                            className={`py-2.5 rounded-xl border text-base font-extrabold active:scale-95 ${
                              isEq
                                ? 'bg-teal-700 text-white border-teal-700'
                                : isOp
                                ? 'bg-amber-50 text-amber-900 border-amber-200'
                                : 'bg-slate-50 text-slate-900 border-slate-200'
                            }`}
                          >
                            {key}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </form>
          </div>
        );
      })()}

      {/* Waiver Modal */}
      {waiverModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md bg-white rounded-2xl p-5 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-slate-900">Byaaj Maaf Karein (Waiver)</h2>
              <button onClick={() => setWaiverModal(false)} className="p-1 text-slate-400">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSaveWaiver} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Waive Amount (₹) — Max {formatRupees(balance.interestPaise)}
                </label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={waiverRs}
                  onChange={(e) => setWaiverRs(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Reason *
                </label>
                <input
                  type="text"
                  required
                  value={waiverReason}
                  onChange={(e) => setWaiverReason(e.target.value)}
                  placeholder="Jaise: Regular customer, paid fully"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-semibold text-sm"
              >
                Confirm Waiver
              </button>
            </form>
          </div>
        </div>
      )}
      {/* Edit Entry Modal */}
      {editingTxId && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md bg-white rounded-2xl p-5 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-slate-900">Entry Edit Karein</h2>
              <button onClick={() => setEditingTxId(null)} className="p-1 text-slate-400">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (savingEditRef.current) return;
                const paise = Math.round((Number(editAmountRs) || 0) * 100);
                if (paise <= 0 || !editDate) return;
                savingEditRef.current = true;
                setIsSavingEdit(true);
                editTransaction(editingTxId, {
                  amountPaise: paise,
                  entryDate: editDate,
                  note: editNote.trim() || undefined,
                  billPhotoUrl: editBillPhotoUrl,
                });
                setEditingTxId(null);
                setIsSavingEdit(false);
                savingEditRef.current = false;
              }}
              className="space-y-3"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Amount (₹) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={editAmountRs}
                  onChange={(e) => setEditAmountRs(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Date *
                </label>
                <input
                  type="date"
                  required
                  value={editDate}
                  onChange={(e) => setEditDate(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Note (optional)
                </label>
                <input
                  type="text"
                  value={editNote}
                  onChange={(e) => setEditNote(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="flex items-center justify-center gap-2 w-full py-2 border border-dashed border-slate-300 rounded-xl text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">
                  <Camera className="h-4 w-4 text-teal-700" />
                  <span>{editBillPhotoUrl ? 'Bill Photo Badlein' : 'Bill Photo Attach Karein'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const reader = new FileReader();
                      reader.onload = () => setEditBillPhotoUrl(reader.result as string);
                      reader.readAsDataURL(file);
                    }}
                  />
                </label>
              </div>
              <button
                type="submit"
                disabled={isSavingEdit}
                className="w-full py-2.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white rounded-xl font-semibold text-sm"
              >
                {isSavingEdit ? 'Save ho raha hai...' : 'Update Entry'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Void Entry Modal */}
      {voidingTxId && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md bg-white rounded-2xl p-5 shadow-xl">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-bold text-slate-900">Entry Void Karein</h2>
              <button onClick={() => setVoidingTxId(null)} className="p-1 text-slate-400">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!voidReasonInput.trim()) return;
                voidTransaction(voidingTxId, voidReasonInput.trim());
                setVoidingTxId(null);
              }}
              className="space-y-3"
            >
              <input
                type="text"
                required
                autoFocus
                value={voidReasonInput}
                onChange={(e) => setVoidReasonInput(e.target.value)}
                placeholder="Void karne ka reason likhein..."
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
              <button
                type="submit"
                className="w-full py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-semibold text-sm"
              >
                Confirm Void
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Permanent Delete Entry Modal */}
      {deletingTxId && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md bg-white rounded-2xl p-5 shadow-xl space-y-3">
            <h2 className="text-base font-bold text-slate-900">Entry UI se Hatayein?</h2>
            <p className="text-xs text-slate-600">
              Ye entry app ke UI se hat jayegi, lekin Supabase mein backup ke roop mein safe rahegi.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setDeletingTxId(null)}
                className="py-2.5 border border-slate-300 rounded-xl text-sm font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  permanentDeleteTransaction(deletingTxId);
                  setDeletingTxId(null);
                }}
                className="py-2.5 bg-rose-600 text-white rounded-xl text-sm font-semibold"
              >
                Haan, Hatayein
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit / Delete Party Modal */}
      {editPartyModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-white rounded-2xl p-5 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-slate-900">Party Edit Karein</h2>
              <button onClick={() => setEditPartyModal(false)} className="p-1 text-slate-400">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (savingPartyEditRef.current) return;
                const cleanPhone = epPhone.replace(/\D/g, '');
                if (!epName.trim() || cleanPhone.length !== 10) return;
                savingPartyEditRef.current = true;
                setIsSavingPartyEdit(true);
                editParty(party.id, {
                  name: epName.trim(),
                  phone: cleanPhone,
                  address: epAddress.trim() || undefined,
                  gstin: epGstin.trim() || undefined,
                  dueDate: epDueDate || undefined,
                  creditLimitPaise: epLimit ? Math.round(Number(epLimit) * 100) : undefined,
                  interestOverride: epInterest
                    ? {
                        interestEnabled: true,
                        graceValue:
                          epGraceDays.trim() === ''
                            ? book.defaultPolicy.graceValue
                            : Math.max(0, Number(epGraceDays) || 0),
                        graceUnit: 'days',
                        ratePercent:
                          epRatePercent.trim() === ''
                            ? book.defaultPolicy.ratePercent
                            : Math.max(0, Number(epRatePercent) || 0),
                        ratePeriod: 'monthly',
                      }
                    : { interestEnabled: false },
                  messageLanguage: epLang,
                });
                setEditPartyModal(false);
                setIsSavingPartyEdit(false);
                savingPartyEditRef.current = false;
              }}
              className="space-y-3"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Naam *</label>
                <input
                  type="text"
                  required
                  value={epName}
                  onChange={(e) => setEpName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Mobile (10 digits) *</label>
                <input
                  type="tel"
                  required
                  minLength={10}
                  maxLength={10}
                  value={epPhone}
                  onChange={(e) => setEpPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Address</label>
                  <input
                    type="text"
                    value={epAddress}
                    onChange={(e) => setEpAddress(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">GSTIN</label>
                  <input
                    type="text"
                    value={epGstin}
                    onChange={(e) => setEpGstin(e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs"
                  />
                </div>
              </div>
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700">Set Due Date</label>
                  {epDueDate && (
                    <button
                      type="button"
                      onClick={() => setEpDueDate('')}
                      className="text-[11px] text-rose-600 font-semibold"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {[7, 14, 30].map((d) => {
                    const target = addDays(todayIST(), d);
                    return (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setEpDueDate(target)}
                        className={`py-1 rounded-lg text-xs font-semibold border ${
                          epDueDate === target
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-white text-slate-700 border-slate-200'
                        }`}
                      >
                        {d} din
                      </button>
                    );
                  })}
                </div>
                <input
                  type="date"
                  value={epDueDate}
                  onChange={(e) => setEpDueDate(e.target.value)}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Credit Limit (₹)</label>
                <input
                  type="number"
                  value={epLimit}
                  onChange={(e) => setEpLimit(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  SMS & WhatsApp Language
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['hinglish', 'hindi', 'english'] as const).map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => setEpLang(lang)}
                      className={`py-2 rounded-lg text-xs font-semibold border capitalize ${
                        epLang === lang
                          ? 'bg-emerald-50 border-emerald-600 text-emerald-700'
                          : 'border-slate-200 text-slate-600'
                      }`}
                    >
                      {lang}
                    </button>
                  ))}
                </div>
              </div>
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-2.5">
                <label className="flex items-center justify-between text-xs font-semibold text-slate-800">
                  <span>Byaaj (Interest) Enabled</span>
                  <input
                    type="checkbox"
                    checked={epInterest}
                    onChange={(e) => setEpInterest(e.target.checked)}
                    className="h-4 w-4 accent-emerald-600"
                  />
                </label>
                {epInterest && (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Grace Period (Din)
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={epGraceDays}
                        onChange={(e) => setEpGraceDays(e.target.value)}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Byaaj Rate (% / Mo)
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        value={epRatePercent}
                        onChange={(e) => setEpRatePercent(e.target.value)}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                      />
                    </div>
                  </div>
                )}
              </div>
              <button
                type="submit"
                disabled={isSavingPartyEdit}
                className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-xl font-semibold text-sm"
              >
                {isSavingPartyEdit ? 'Save ho raha hai...' : 'Save Changes'}
              </button>
            </form>

            <div className="mt-4 pt-3 border-t border-slate-200 space-y-2">
              {!party.isDeleted && (
                <button
                  type="button"
                  onClick={() => {
                    archiveParty(party.id, !party.isArchived);
                    setEditPartyModal(false);
                    if (!party.isArchived) router.push('/');
                  }}
                  className="w-full py-2 text-xs font-semibold text-amber-700 bg-amber-50 hover:bg-amber-100 rounded-lg"
                >
                  {party.isArchived ? 'Unarchive Party (Wapas Layein)' : 'Archive Party (Hide Karein)'}
                </button>
              )}
              {!deletePartyConfirm ? (
                <button
                  onClick={() => setDeletePartyConfirm(true)}
                  className="w-full py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 rounded-lg"
                >
                  Delete Party
                </button>
              ) : (
                <div className="space-y-2">
                  <p className="text-xs text-rose-600 font-medium text-center">
                    Kya aap is party ko delete karna chahte hain?
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => setDeletePartyConfirm(false)}
                      className="py-2 border border-slate-300 rounded-lg text-xs font-semibold"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={() => {
                        deleteParty(party.id);
                        router.push('/');
                      }}
                      className="py-2 bg-rose-600 text-white rounded-lg text-xs font-semibold"
                    >
                      Confirm Delete
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {/* Send Reminder Modal */}
      {reminderModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-3 sm:p-4 print:hidden">
          <div className="w-full max-w-md max-h-[92dvh] overflow-y-auto bg-white rounded-2xl p-4 sm:p-5 shadow-xl space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">Send Reminder</h2>
              <button onClick={() => setReminderModal(false)} className="p-1 text-slate-400">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(['hinglish', 'hindi', 'english'] as const).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => {
                    setReminderLang(lang);
                    setReminderDraft(
                      buildReminderMessage({
                        language: lang,
                        partyName: party.name,
                        balancePaise: balance.totalDuePaise,
                        upiId: effectiveUpiId,
                      })
                    );
                  }}
                  className={`py-1.5 rounded-lg text-xs font-semibold border capitalize ${
                    reminderLang === lang
                      ? 'bg-emerald-50 border-emerald-600 text-emerald-700'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  {lang}
                </button>
              ))}
            </div>

            <textarea
              ref={(el) => {
                if (el) {
                  el.style.height = 'auto';
                  el.style.height = `${el.scrollHeight + 4}px`;
                }
              }}
              rows={9}
              value={reminderDraft}
              onChange={(e) => {
                setReminderDraft(e.target.value);
                e.target.style.height = 'auto';
                e.target.style.height = `${e.target.scrollHeight + 4}px`;
              }}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm leading-relaxed overflow-hidden resize-none"
            />

            {!party.phone?.replace(/\D/g, '') ? (
              <p className="text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                Is party ka number nahi hai.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    logReminder(book.id, party.id, party.name, 'whatsapp', 'reminder');
                    window.open(buildWhatsAppUrl(party.phone, reminderDraft), '_blank', 'noopener,noreferrer');
                    setReminderModal(false);
                  }}
                  className="py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-semibold flex items-center justify-center gap-1.5"
                >
                  <MessageCircle className="h-4 w-4" />
                  WhatsApp
                </button>
                <button
                  type="button"
                  onClick={() => {
                    logReminder(book.id, party.id, party.name, 'sms', 'reminder');
                    window.location.href = buildSmsUrl(party.phone, reminderDraft);
                    setReminderModal(false);
                  }}
                  className="py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-sm font-semibold flex items-center justify-center gap-1.5"
                >
                  <Send className="h-4 w-4" />
                  SMS
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Request Money / UPI QR Modal */}
      {requestMoneyModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4 print:hidden">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-white rounded-2xl p-5 shadow-xl space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">Request Money (UPI QR)</h2>
              <button onClick={() => setRequestMoneyModal(false)} className="p-1 text-slate-400">
                <X className="h-5 w-5" />
              </button>
            </div>

            {!effectiveUpiId ? (
              <div className="text-center py-6 space-y-3">
                <p className="text-xs text-slate-600">
                  Pehle Settings mein apna UPI ID save karein.
                </p>
                <Link
                  href="/settings"
                  onClick={() => setRequestMoneyModal(false)}
                  className="inline-block px-4 py-2 bg-emerald-600 text-white rounded-xl text-xs font-semibold"
                >
                  Settings Kholein
                </Link>
              </div>
            ) : (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Amount (₹, optional)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={qrAmountRs}
                    onChange={(e) => setQrAmountRs(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-base font-bold"
                  />
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 flex flex-col items-center gap-2">
                  <div className="text-xs font-bold text-slate-900">{SHOP_DISPLAY_NAME}</div>
                  {qrDataUrl && (
                    <img
                      src={qrDataUrl}
                      alt="UPI Payment QR"
                      className="h-48 w-48 rounded-xl border border-slate-200 bg-white"
                    />
                  )}
                  <div className="text-xs font-mono font-bold text-slate-800">{effectiveUpiId}</div>
                  {qrAmountPaise > 0 && (
                    <div className="text-sm font-extrabold text-emerald-700">
                      {formatRupees(qrAmountPaise)}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard?.writeText(effectiveUpiId);
                      setCopiedUpi(true);
                      setTimeout(() => setCopiedUpi(false), 2000);
                    }}
                    className="py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-semibold flex flex-col items-center gap-1"
                  >
                    <Copy className="h-4 w-4" />
                    <span>{copiedUpi ? 'Copied ✓' : 'Copy UPI'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!qrDataUrl}
                    onClick={() => {
                      if (!qrDataUrl) return;
                      const a = document.createElement('a');
                      a.href = qrDataUrl;
                      a.download = `kathua-fresh-upi-qr.png`;
                      a.click();
                    }}
                    className="py-2.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-800 rounded-xl text-xs font-semibold flex flex-col items-center gap-1"
                  >
                    <Download className="h-4 w-4" />
                    <span>Download QR</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const shareText = `Namaste ${party.name} ji, ${SHOP_DISPLAY_NAME} par payment bhejne ke liye:${qrAmountPaise > 0 ? ` Amount: ${formatRupees(qrAmountPaise)}` : ''}\n${buildPaymentFooter(effectiveUpiId)}`;
                      logReminder(book.id, party.id, party.name, 'whatsapp', 'share');
                      if (navigator.share) {
                        try {
                          if (qrDataUrl) {
                            const blob = await (await fetch(qrDataUrl)).blob();
                            const file = new File([blob], 'kathua-fresh-upi-qr.png', { type: 'image/png' });
                            if (navigator.canShare?.({ files: [file] })) {
                              await navigator.share({ title: SHOP_DISPLAY_NAME, text: shareText, files: [file] });
                              return;
                            }
                          }
                          await navigator.share({ title: SHOP_DISPLAY_NAME, text: shareText });
                          return;
                        } catch {
                          // Fallback to WhatsApp below if share dismissed/failed
                        }
                      }
                      if (party.phone?.replace(/\D/g, '')) {
                        window.open(buildWhatsAppUrl(party.phone, shareText), '_blank', 'noopener,noreferrer');
                      }
                    }}
                    className="py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold flex flex-col items-center gap-1"
                  >
                    <Share2 className="h-4 w-4" />
                    <span>Share</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function PartyLedgerPage() {
  return (
    <Suspense fallback={<div className="p-6 text-center text-sm text-slate-500">Loading...</div>}>
      <PartyLedgerContent />
    </Suspense>
  );
}
