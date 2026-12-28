export interface ParsedOldCsvEntry {
  rowNumber: number;
  date: string;
  customerName: string;
  note: string;
  direction: 'gave' | 'got';
  amountPaise: number;
}

export interface CsvParseResult {
  csvHash: string;
  entries: ParsedOldCsvEntry[];
  skippedRows: number;
  error?: string;
}

export interface ImportPlanPartyRef {
  id: string;
  bookId: string;
  name: string;
  isArchived?: boolean;
  isDeleted?: boolean;
}

export interface ImportPlanTxRef {
  id: string;
  bookId: string;
  partyId: string;
  direction: 'gave' | 'got';
  amountPaise: number;
  entryDate: string;
  note?: string;
  isOpeningBalance?: boolean;
  isVoid?: boolean;
  archivedFromUi?: boolean;
}

export interface OldEntriesImportPlan {
  csvHash: string;
  isDuplicateFile: boolean;
  duplicateReason: 'file_hash' | 'all_rows_exist' | null;
  totalParsedEntries: number;
  matchedPartiesCount: number;
  matchedPartyNames: string[];
  newPartyNames: string[];
  matchedPartyIdsWithNewEntries: string[];
  openingBalancesToRemove: Array<{ id: string; partyId: string; partyName: string; amountPaise: number }>;
  entriesToImport: Array<{
    date: string;
    customerName: string;
    normalizedCustomerKey: string;
    existingPartyId: string | null;
    note: string;
    direction: 'gave' | 'got';
    amountPaise: number;
  }>;
  duplicateEntryCount: number;
}

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

export function normalizePartyNameKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

function normalizeNoteKey(note?: string): string {
  return (note ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function buildValidIsoDate(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() + 1 !== month ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function normalizeImportDate(raw: string): string | null {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return null;

  // YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(cleaned);
  if (isoMatch) {
    return buildValidIsoDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
  }

  // DD/MM/YYYY, DD-MM-YYYY, DD/MM/YY, DD-MM-YY
  const dmyMatch = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(cleaned);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    let year = Number(dmyMatch[3]);
    if (dmyMatch[3].length === 2) {
      year += 2000;
    }
    return buildValidIsoDate(year, month, day);
  }

  // DD MMM YYYY or DD-MMM-YYYY (e.g. 15 Oct 2026)
  const monMatch = /^(\d{1,2})[-\s]([A-Za-z]{3,9})[-\s,](\d{2}|\d{4})$/.exec(cleaned);
  if (monMatch) {
    const day = Number(monMatch[1]);
    const month = MONTH_MAP[monMatch[2].toLowerCase()];
    let year = Number(monMatch[3]);
    if (monMatch[3].length === 2) {
      year += 2000;
    }
    if (!month) return null;
    return buildValidIsoDate(year, month, day);
  }

  return null;
}

export function parseAmountToPaise(raw: string): number | null {
  const stripped = raw
    .trim()
    .replace(/^(?:rs\.?|inr|₹)\s*/i, '')
    .replace(/[,\s]/g, '');
  if (!stripped || stripped === '-' || stripped === '--') return 0;
  if (!/^\d+(?:\.\d+)?$/.test(stripped)) return null;
  const num = Number(stripped);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100);
}

export function parseCsvRows(text: string): string[][] {
  const input = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (input[i + 1] === '\n') i += 1;
      row.push(field.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field !== '' || row.length > 0) {
    row.push(field.trim());
    if (row.some((c) => c !== '')) rows.push(row);
  }
  return rows;
}

export function hashCsvText(text: string): string {
  const normalized = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n');

  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < normalized.length; i++) {
    const c = normalized.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function parseOldEntriesCsv(text: string): CsvParseResult {
  const csvHash = hashCsvText(text);
  const rows = parseCsvRows(text);
  if (rows.length < 2) {
    return {
      csvHash,
      entries: [],
      skippedRows: 0,
      error: 'CSV file khali hai ya sirf header hai.',
    };
  }

  const normHeaders = rows[0].map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const findCol = (aliases: string[]) => normHeaders.findIndex((h) => aliases.includes(h));

  const dateCol = findCol(['date', 'entrydate', 'txdate']);
  const nameCol = findCol(['customername', 'partyname', 'party', 'customer', 'name']);
  const noteCol = findCol(['note', 'details', 'description', 'remark', 'remarks']);
  const gaveCol = findCol(['yougave', 'gave', 'debit', 'dr', 'paisediye']);
  const gotCol = findCol(['yougot', 'got', 'credit', 'cr', 'paisemile']);

  if (dateCol === -1 || nameCol === -1 || (gaveCol === -1 && gotCol === -1)) {
    return {
      csvHash,
      entries: [],
      skippedRows: 0,
      error: 'CSV header match nahi hua. Columns rakhein: Date, CustomerName, Note, YouGave, YouGot',
    };
  }

  const entries: ParsedOldCsvEntry[] = [];
  let skippedRows = 0;

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const date = normalizeImportDate(r[dateCol] ?? '');
    const customerName = (r[nameCol] ?? '').trim().replace(/\s+/g, ' ');
    const note = noteCol >= 0 ? (r[noteCol] ?? '').trim() : '';
    const gavePaise = gaveCol >= 0 ? parseAmountToPaise(r[gaveCol] ?? '') : 0;
    const gotPaise = gotCol >= 0 ? parseAmountToPaise(r[gotCol] ?? '') : 0;

    if (!date || !customerName || gavePaise === null || gotPaise === null) {
      skippedRows += 1;
      continue;
    }
    if (gavePaise <= 0 && gotPaise <= 0) {
      skippedRows += 1;
      continue;
    }

    if (gavePaise > 0) {
      entries.push({
        rowNumber: i + 1,
        date,
        customerName,
        note,
        direction: 'gave',
        amountPaise: gavePaise,
      });
    }
    if (gotPaise > 0) {
      entries.push({
        rowNumber: i + 1,
        date,
        customerName,
        note,
        direction: 'got',
        amountPaise: gotPaise,
      });
    }
  }

  if (entries.length === 0) {
    return {
      csvHash,
      entries: [],
      skippedRows,
      error: 'CSV mein koi valid entry nahi mili (Date aur YouGave/YouGot check karein).',
    };
  }

  return { csvHash, entries, skippedRows };
}

function entryFingerprintKey(
  partyKey: string,
  entryDate: string,
  direction: 'gave' | 'got',
  amountPaise: number,
  note?: string
): string {
  return `${partyKey}|${entryDate}|${direction}|${amountPaise}|${normalizeNoteKey(note)}`;
}

export function planOldEntriesImport(params: {
  parseResult: CsvParseResult;
  bookId: string;
  existingParties: ImportPlanPartyRef[];
  existingTransactions: ImportPlanTxRef[];
  importedCsvHashes: string[];
}): OldEntriesImportPlan {
  const { parseResult, bookId, existingParties, existingTransactions, importedCsvHashes } = params;

  const bookParties = existingParties.filter((p) => p.bookId === bookId && !p.isDeleted);
  const partyByKey = new Map<string, ImportPlanPartyRef>();
  for (const p of bookParties) {
    const key = normalizePartyNameKey(p.name);
    const prev = partyByKey.get(key);
    // Prefer active (non-archived) party when matching by name
    if (!prev || (prev.isArchived && !p.isArchived)) {
      partyByKey.set(key, p);
    }
  }

  const partyKeyById = new Map<string, string>();
  for (const p of bookParties) {
    partyKeyById.set(p.id, normalizePartyNameKey(p.name));
  }

  // Build multiset count of existing non-void non-opening transactions so repeated identical rows
  // within one new CSV import all import, while re-importing the same file skips already-saved rows.
  const existingTxCount = new Map<string, number>();
  for (const tx of existingTransactions) {
    if (tx.bookId !== bookId || tx.isVoid || tx.archivedFromUi || tx.isOpeningBalance) continue;
    const pKey = partyKeyById.get(tx.partyId);
    if (!pKey) continue;
    const fp = entryFingerprintKey(pKey, tx.entryDate, tx.direction, tx.amountPaise, tx.note);
    existingTxCount.set(fp, (existingTxCount.get(fp) ?? 0) + 1);
  }

  const matchedNamesMap = new Map<string, string>();
  const newNamesMap = new Map<string, string>();
  const matchedPartyIdsWithNewEntriesSet = new Set<string>();
  const entriesToImport: OldEntriesImportPlan['entriesToImport'] = [];
  let duplicateEntryCount = 0;

  const hasFileHashMatch = importedCsvHashes.includes(parseResult.csvHash);

  for (const e of parseResult.entries) {
    const normKey = normalizePartyNameKey(e.customerName);
    const matched = partyByKey.get(normKey) ?? null;

    if (matched) {
      matchedNamesMap.set(normKey, matched.name);
    } else if (!newNamesMap.has(normKey)) {
      newNamesMap.set(normKey, e.customerName);
    }

    const fp = entryFingerprintKey(normKey, e.date, e.direction, e.amountPaise, e.note);
    const remainingExisting = existingTxCount.get(fp) ?? 0;
    if (remainingExisting > 0) {
      existingTxCount.set(fp, remainingExisting - 1);
      duplicateEntryCount += 1;
      continue;
    }

    if (matched) {
      matchedPartyIdsWithNewEntriesSet.add(matched.id);
    }
    entriesToImport.push({
      date: e.date,
      customerName: matched ? matched.name : (newNamesMap.get(normKey) ?? e.customerName),
      normalizedCustomerKey: normKey,
      existingPartyId: matched ? matched.id : null,
      note: e.note,
      direction: e.direction,
      amountPaise: e.amountPaise,
    });
  }

  const allRowsExist = parseResult.entries.length > 0 && entriesToImport.length === 0;
  const isDuplicateFile = hasFileHashMatch || allRowsExist;

  const openingBalancesToRemove: OldEntriesImportPlan['openingBalancesToRemove'] = [];
  if (!isDuplicateFile && matchedPartyIdsWithNewEntriesSet.size > 0) {
    const nameById = new Map(bookParties.map((p) => [p.id, p.name]));
    for (const tx of existingTransactions) {
      if (tx.bookId !== bookId || tx.isVoid || tx.archivedFromUi) continue;
      if (!matchedPartyIdsWithNewEntriesSet.has(tx.partyId)) continue;
      const isOpening =
        Boolean(tx.isOpeningBalance) ||
        (tx.note ?? '').trim().toLowerCase() === 'opening balance';
      if (isOpening) {
        openingBalancesToRemove.push({
          id: tx.id,
          partyId: tx.partyId,
          partyName: nameById.get(tx.partyId) ?? 'Party',
          amountPaise: tx.amountPaise,
        });
      }
    }
  }

  return {
    csvHash: parseResult.csvHash,
    isDuplicateFile,
    duplicateReason: hasFileHashMatch ? 'file_hash' : allRowsExist ? 'all_rows_exist' : null,
    totalParsedEntries: parseResult.entries.length,
    matchedPartiesCount: matchedNamesMap.size,
    matchedPartyNames: Array.from(matchedNamesMap.values()),
    newPartyNames: Array.from(newNamesMap.values()),
    matchedPartyIdsWithNewEntries: Array.from(matchedPartyIdsWithNewEntriesSet),
    openingBalancesToRemove,
    entriesToImport: isDuplicateFile ? [] : entriesToImport,
    duplicateEntryCount,
  };
}
