import { NextResponse } from 'next/server';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_UPI_ID, resolveUpiId } from '@/lib/format';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(val: unknown): val is string {
  return typeof val === 'string' && UUID_REGEX.test(val);
}

let cachedAdminClient: SupabaseClient | null = null;

function getAdminClient(): SupabaseClient {
  if (cachedAdminClient) return cachedAdminClient;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error('Missing Supabase environment variables');
  }
  cachedAdminClient = createClient(url, key);
  return cachedAdminClient;
}

async function resolveBookId(sb: SupabaseClient, rawBookId?: string): Promise<string> {
  if (isUuid(rawBookId)) {
    const { data } = await sb.from('books').select('id').eq('id', rawBookId).maybeSingle();
    if (data?.id) return data.id;
  }
  const { data: existingBooks, error } = await sb
    .from('books')
    .select('id')
    .order('created_at', { ascending: true })
    .limit(1);
  if (error) throw error;
  if (existingBooks && existingBooks.length > 0) {
    return existingBooks[0].id;
  }
  const { data: inserted, error: seedErr } = await sb
    .from('books')
    .insert({
      name: 'Premium General Store',
      shop_name: 'Premium General Store, Kathua',
      upi_id: DEFAULT_UPI_ID,
      phone: '9876543210',
    })
    .select('id')
    .single();
  if (seedErr) throw seedErr;
  return inserted.id;
}

async function fetchAllPaginated(
  fetchPage: (
    from: number,
    to: number,
    withCount?: boolean
  ) => Promise<{
    data: Record<string, unknown>[] | null;
    error: { message: string } | null;
    count?: number | null;
  }>
): Promise<Record<string, unknown>[]> {
  const PAGE_SIZE = 1000;
  const first = await fetchPage(0, PAGE_SIZE - 1, true);
  if (first.error) throw first.error;
  const firstRows = first.data ?? [];
  const totalCount = typeof first.count === 'number' ? first.count : 0;
  if (firstRows.length < PAGE_SIZE) return firstRows;

  const all: Record<string, unknown>[] = [...firstRows];
  if (totalCount > PAGE_SIZE) {
    const offsets: number[] = [];
    for (let from = PAGE_SIZE; from < Math.min(totalCount, 50_000); from += PAGE_SIZE) {
      offsets.push(from);
    }
    for (let i = 0; i < offsets.length; i += 4) {
      const slice = offsets.slice(i, i + 4);
      const pages = await Promise.all(
        slice.map(async (from) => {
          const { data, error } = await fetchPage(from, from + PAGE_SIZE - 1, false);
          if (error) throw error;
          return data ?? [];
        })
      );
      for (const rows of pages) all.push(...rows);
    }
    return all;
  }

  for (let from = PAGE_SIZE; from < 50_000; from += PAGE_SIZE) {
    const { data, error } = await fetchPage(from, from + PAGE_SIZE - 1, false);
    if (error) throw error;
    const rows = data ?? [];
    all.push(...rows);
    if (rows.length < PAGE_SIZE) break;
  }
  return all;
}

export async function GET(req: Request) {
  try {
    const sb = getAdminClient();
    const { searchParams } = new URL(req.url);
    const light = searchParams.get('light') === '1';
    const txOnly = searchParams.get('txOnly') === '1';
    const idsOnly = searchParams.get('idsOnly') === '1';
    const txSince = searchParams.get('txSince');
    const auditOnly = searchParams.get('audit') === '1';
    const partyBillsId = searchParams.get('partyBills');
    const txOffset = Math.max(0, Number(searchParams.get('txOffset') ?? '0') || 0);
    const txLimit = Math.min(2000, Math.max(100, Number(searchParams.get('txLimit') ?? '1500') || 1500));
    const txLightCols =
      'id,book_id,party_id,direction,amount_paise,entry_date,due_date,interest_free_till,policy_snapshot,note,is_opening_balance,is_void,void_reason,created_at';
    const partyCols = light || idsOnly
      ? 'id,book_id,type,name,phone,address,tags,credit_limit_paise,interest_override,reminder_opt_out,is_archived,created_at'
      : '*';

    if (partyBillsId && isUuid(partyBillsId)) {
      const { data: billRows, error } = await sb
        .from('transactions')
        .select('id,bill_photo_path')
        .eq('party_id', partyBillsId)
        .not('bill_photo_path', 'is', null);
      if (error) throw error;
      return NextResponse.json(
        { bills: billRows ?? [] },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (auditOnly) {
      const { data: books } = await sb.from('books').select('id').order('created_at', { ascending: true }).limit(1);
      const { data: auditLogs, error } = await sb
        .from('audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(80);
      if (error) throw error;
      return NextResponse.json({ books: books ?? [], auditLogs: auditLogs ?? [] });
    }

    if (txSince) {
      const parsedMs = Date.parse(txSince);
      if (!Number.isFinite(parsedMs)) {
        return NextResponse.json({ error: 'Invalid txSince parameter' }, { status: 400 });
      }
      const sinceIso = new Date(Math.max(0, parsedMs - 5000)).toISOString();
      const updatedRows = await fetchAllPaginated(async (from, to, withCount) => {
        const res = await sb
          .from('transactions')
          .select(txLightCols, withCount ? { count: 'exact' } : undefined)
          .gte('updated_at', sinceIso)
          .order('updated_at', { ascending: false })
          .range(from, to);
        return {
          data: res.data as unknown as Record<string, unknown>[] | null,
          error: res.error,
          count: res.count,
        };
      });
      return NextResponse.json(
        { transactions: updatedRows },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (idsOnly) {
      const [booksRes, allParties, allTxMeta, allAdjustments, latestUpdatedRes] = await Promise.all([
        sb.from('books').select('*').order('created_at', { ascending: true }),
        fetchAllPaginated(async (from, to, withCount) => {
          const res = await sb
            .from('parties')
            .select(partyCols, withCount ? { count: 'exact' } : undefined)
            .order('created_at', { ascending: true })
            .range(from, to);
          return {
            data: res.data as unknown as Record<string, unknown>[] | null,
            error: res.error,
            count: res.count,
          };
        }),
        fetchAllPaginated(async (from, to, withCount) => {
          const res = await sb
            .from('transactions')
            .select('id,void_reason', withCount ? { count: 'exact' } : undefined)
            .order('created_at', { ascending: false })
            .range(from, to);
          return {
            data: res.data as unknown as Record<string, unknown>[] | null,
            error: res.error,
            count: res.count,
          };
        }),
        fetchAllPaginated(async (from, to, withCount) => {
          const res = await sb
            .from('adjustments')
            .select('*', withCount ? { count: 'exact' } : undefined)
            .order('created_at', { ascending: false })
            .range(from, to);
          return {
            data: res.data as unknown as Record<string, unknown>[] | null,
            error: res.error,
            count: res.count,
          };
        }),
        sb
          .from('transactions')
          .select('updated_at')
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);

      if (booksRes.error) throw booksRes.error;
      const books = booksRes.data ?? [];
      const txIds: string[] = [];
      const purgedTxIds: string[] = [];
      for (const row of allTxMeta) {
        const id = String(row.id ?? '');
        if (!id) continue;
        if (row.void_reason === 'PURGED_FROM_UI') purgedTxIds.push(id);
        else txIds.push(id);
      }
      return NextResponse.json(
        {
          books: books.map((b: Record<string, unknown>) => ({
            ...b,
            upi_id: resolveUpiId(typeof b.upi_id === 'string' ? b.upi_id : undefined),
          })),
          parties: allParties,
          adjustments: allAdjustments,
          txIds,
          purgedTxIds,
          totalTransactions: txIds.length,
          maxTxUpdatedAt: latestUpdatedRes.data?.updated_at
            ? String(latestUpdatedRes.data.updated_at)
            : null,
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const fetchTxSlice = async (offset: number, limit: number) => {
      const cols = light || txOnly ? txLightCols : '*';
      // Fetch up to `limit` in PostgREST 1000-row pages cleanly so 1,000-row cap never truncates data
      const rows: Record<string, unknown>[] = [];
      let totalCount = 0;
      for (let sub = 0; sub < limit; sub += 1000) {
        const from = offset + sub;
        const to = offset + Math.min(limit, sub + 1000) - 1;
        const q = sb
          .from('transactions')
          .select(cols, sub === 0 ? { count: 'exact' } : undefined)
          .order('created_at', { ascending: false })
          .range(from, to);
        const finalQ = light || txOnly ? q.or('void_reason.is.null,void_reason.neq.PURGED_FROM_UI') : q;
        const { data, error, count } = await finalQ;
        if (error) throw error;
        if (sub === 0 && typeof count === 'number') totalCount = count;
        const batch = (data as unknown as Record<string, unknown>[] | null) ?? [];
        rows.push(...batch);
        if (batch.length < to - from + 1) break;
      }
      const effectiveTotal = totalCount || offset + rows.length;
      return {
        rows,
        totalTransactions: effectiveTotal,
        nextTxOffset: offset + rows.length,
        hasMoreTransactions: offset + rows.length < effectiveTotal,
      };
    };

    if (txOnly) {
      const txSlice = await fetchTxSlice(txOffset, txLimit);
      return NextResponse.json(
        {
          transactions: txSlice.rows,
          totalTransactions: txSlice.totalTransactions,
          nextTxOffset: txSlice.nextTxOffset,
          hasMoreTransactions: txSlice.hasMoreTransactions,
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const [booksRes, allParties, txSlice, allAdjustments, auditRes] = await Promise.all([
      sb.from('books').select('*').order('created_at', { ascending: true }),
      fetchAllPaginated(async (from, to, withCount) => {
        const res = await sb
          .from('parties')
          .select(partyCols, withCount ? { count: 'exact' } : undefined)
          .order('created_at', { ascending: true })
          .range(from, to);
        return {
          data: res.data as unknown as Record<string, unknown>[] | null,
          error: res.error,
          count: res.count,
        };
      }),
      fetchTxSlice(0, txLimit),
      fetchAllPaginated(async (from, to, withCount) => {
        const res = await sb
          .from('adjustments')
          .select('*', withCount ? { count: 'exact' } : undefined)
          .order('created_at', { ascending: false })
          .range(from, to);
        return {
          data: res.data as unknown as Record<string, unknown>[] | null,
          error: res.error,
          count: res.count,
        };
      }),
      light
        ? Promise.resolve({ data: [], error: null })
        : sb.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(80),
    ]);

    if (booksRes.error) throw booksRes.error;

    let books = booksRes.data ?? [];
    if (books.length === 0) {
      const { data: inserted, error: seedErr } = await sb
        .from('books')
        .insert({
          name: 'Premium General Store',
          shop_name: 'Premium General Store, Kathua',
          upi_id: DEFAULT_UPI_ID,
          phone: '9876543210',
        })
        .select('*');
      if (seedErr) throw seedErr;
      books = inserted ?? [];
    }

    return NextResponse.json(
      {
        books: books.map((b: Record<string, unknown>) => ({
          ...b,
          upi_id: resolveUpiId(typeof b.upi_id === 'string' ? b.upi_id : undefined),
        })),
        parties: allParties,
        transactions: txSlice.rows,
        totalTransactions: txSlice.totalTransactions,
        nextTxOffset: txSlice.nextTxOffset,
        hasMoreTransactions: txSlice.hasMoreTransactions,
        adjustments: allAdjustments,
        auditLogs: auditRes.data ?? [],
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Sync failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

function buildPartyTags(payload: {
  gstin?: string;
  dueDate?: string;
  promiseDate?: string;
  messageLanguage?: string;
  isDeleted?: boolean;
  isArchived?: boolean;
}): string[] {
  const tags: string[] = [];
  if (payload.gstin) tags.push(`gstin:${payload.gstin}`);
  if (payload.dueDate) tags.push(`due:${payload.dueDate}`);
  if (payload.promiseDate) tags.push(`promise:${payload.promiseDate}`);
  if (payload.messageLanguage) tags.push(`lang:${payload.messageLanguage}`);
  if (payload.isDeleted) tags.push('deleted_to_bin');
  else if (payload.isArchived) tags.push('archived_only');
  return tags;
}

function buildPartyDbRow(p: Record<string, unknown>, bookId: string) {
  return {
    ...(isUuid(p.id) ? { id: p.id } : {}),
    book_id: bookId,
    type: p.type === 'supplier' ? 'supplier' : 'customer',
    name: String(p.name || 'Customer'),
    phone: p.phone ? String(p.phone) : null,
    address: p.address ?? null,
    notes: p.notes ?? null,
    tags: buildPartyTags({
      gstin: typeof p.gstin === 'string' ? p.gstin : undefined,
      dueDate: typeof p.dueDate === 'string' ? p.dueDate : undefined,
      promiseDate: typeof p.promiseDate === 'string' ? p.promiseDate : undefined,
      messageLanguage: typeof p.messageLanguage === 'string' ? p.messageLanguage : undefined,
      isDeleted: Boolean(p.isDeleted),
      isArchived: Boolean(p.isArchived),
    }),
    credit_limit_paise: p.creditLimitPaise ?? null,
    interest_override: p.interestOverride ?? null,
    reminder_opt_out: Boolean(p.reminderOptOut),
    is_archived: Boolean(p.isArchived || p.isDeleted),
    ...(typeof p.createdAt === 'string' && !Number.isNaN(Date.parse(p.createdAt))
      ? { created_at: p.createdAt }
      : {}),
  };
}

function buildTxDbRow(t: Record<string, unknown>, bookId: string, forceImported = false) {
  const rawSnap = ((t.policySnapshot as Record<string, unknown>) ?? {}) as Record<string, unknown>;
  const isImp = forceImported || Boolean(t.isImported) || Boolean(rawSnap._isImported);
  const snapshotWithMeta = {
    ...rawSnap,
    ...(t.paymentMode ? { _paymentMode: t.paymentMode } : {}),
    ...(isImp ? { _isImported: true, interestEnabled: false, ratePercent: 0 } : {}),
  };
  return {
    ...(isUuid(t.id) ? { id: t.id } : {}),
    book_id: bookId,
    party_id: t.partyId,
    direction: t.direction === 'got' ? 'got' : 'gave',
    amount_paise: t.amountPaise,
    entry_date: t.entryDate,
    due_date: t.dueDate ?? t.entryDate,
    interest_free_till: t.interestFreeTill ?? t.entryDate,
    policy_snapshot: snapshotWithMeta,
    note: t.note ?? null,
    bill_photo_path: t.billPhotoUrl ?? null,
    is_opening_balance: forceImported ? false : Boolean(t.isOpeningBalance),
    is_void: Boolean(t.isVoid),
    ...(t.voidReason ? { void_reason: String(t.voidReason) } : {}),
    ...(typeof t.createdAt === 'string' && !Number.isNaN(Date.parse(t.createdAt))
      ? { created_at: t.createdAt }
      : {}),
    updated_at: new Date().toISOString(),
  };
}

function dedupeRowsById<T extends { id?: unknown }>(rows: T[]): T[] {
  const byId = new Map<string, T>();
  const anon: T[] = [];
  for (const r of rows) {
    if (isUuid(r.id)) {
      byId.set(r.id, r);
    } else {
      anon.push(r);
    }
  }
  return [...byId.values(), ...anon];
}

function isRowConstraintError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  if (err.code === '23503' || err.code === '23514' || err.code === '22P02' || err.code === '23502') {
    return true;
  }
  const m = (err.message || '').toLowerCase();
  return (
    m.includes('foreign key') ||
    m.includes('violates check') ||
    m.includes('invalid input syntax') ||
    m.includes('null value')
  );
}

async function upsertPartiesInChunks(
  sb: SupabaseClient,
  parties: Record<string, unknown>[],
  bookId: string
) {
  const mapped = dedupeRowsById(parties.map((p) => buildPartyDbRow(p, bookId)));
  for (let i = 0; i < mapped.length; i += 200) {
    const chunk = mapped.slice(i, i + 200);
    const { error } = await sb.from('parties').upsert(chunk, { onConflict: 'id' });
    if (error) throw error;
  }
}

async function upsertTxBatchSafe(
  sb: SupabaseClient,
  chunk: ReturnType<typeof buildTxDbRow>[]
): Promise<void> {
  if (chunk.length === 0) return;
  const { error } = await sb.from('transactions').upsert(chunk, { onConflict: 'id' });
  if (!error) return;
  if (!isRowConstraintError(error)) {
    throw error;
  }
  // Isolate and skip only single orphaned-FK or constraint-failing row so valid rows never stall
  if (chunk.length === 1) {
    return;
  }
  const mid = Math.floor(chunk.length / 2);
  await upsertTxBatchSafe(sb, chunk.slice(0, mid));
  await upsertTxBatchSafe(sb, chunk.slice(mid));
}

async function upsertTxsInChunks(
  sb: SupabaseClient,
  transactions: Record<string, unknown>[],
  bookId: string,
  forceImported = false
) {
  const validRows = dedupeRowsById(
    transactions
      .filter((t) => isUuid(t.partyId) && Number(t.amountPaise) > 0 && Boolean(t.entryDate))
      .map((t) => buildTxDbRow(t, bookId, forceImported))
  );
  for (let i = 0; i < validRows.length; i += 250) {
    await upsertTxBatchSafe(sb, validRows.slice(i, i + 250));
  }
}

async function markPurgedTxsInChunks(sb: SupabaseClient, txIds: string[]) {
  for (let i = 0; i < txIds.length; i += 200) {
    const chunk = txIds.slice(i, i + 200);
    const { error } = await sb
      .from('transactions')
      .update({ is_void: true, void_reason: 'PURGED_FROM_UI', updated_at: new Date().toISOString() })
      .in('id', chunk);
    if (error) throw error;
  }
}

export async function POST(req: Request) {
  try {
    const sb = getAdminClient();
    const body = await req.json();
    const { type, payload } = body;

    if (type === 'FETCH_TX_BY_IDS') {
      const reqIds = Array.isArray(payload?.ids)
        ? (payload.ids as unknown[]).filter(isUuid).slice(0, 3000)
        : [];
      const txLightCols =
        'id,book_id,party_id,direction,amount_paise,entry_date,due_date,interest_free_till,policy_snapshot,note,is_opening_balance,is_void,void_reason,created_at';
      const rows: Record<string, unknown>[] = [];
      for (let i = 0; i < reqIds.length; i += 200) {
        const chunk = reqIds.slice(i, i + 200);
        const { data, error } = await sb
          .from('transactions')
          .select(txLightCols)
          .in('id', chunk);
        if (error) throw error;
        if (data) rows.push(...(data as unknown as Record<string, unknown>[]));
      }
      return NextResponse.json({ ok: true, transactions: rows });
    }

    if (type === 'ADD_BOOK') {
      const bookUuid = isUuid(payload?.id) ? payload.id : undefined;
      const { data: insertedBook, error } = await sb
        .from('books')
        .upsert(
          {
            ...(bookUuid ? { id: bookUuid } : {}),
            name: payload?.name || 'New Book',
            shop_name: payload?.shopName || payload?.name || 'New Book',
            upi_id: resolveUpiId(payload?.upiId),
            phone: payload?.phone || null,
            default_policy: payload?.defaultPolicy ?? undefined,
            manager_waiver_limit_paise: payload?.managerWaiverLimitPaise ?? 50000,
          },
          { onConflict: 'id' }
        )
        .select('id')
        .single();
      if (error) throw error;
      if (body.audit && insertedBook?.id) {
        await sb.from('audit_logs').insert({
          book_id: insertedBook.id,
          actor_name: body.audit.actorName,
          action: body.audit.action,
          entity_type: body.audit.entityType,
          entity_id: isUuid(body.audit.entityId) ? body.audit.entityId : null,
          reason: body.audit.details,
        });
      }
      return NextResponse.json({ ok: true, resolvedBookId: insertedBook?.id ?? bookUuid });
    }

    const bookId = await resolveBookId(sb, payload?.bookId);

    if (type === 'ADD_PARTY') {
      const partyId = isUuid(payload.id) ? payload.id : undefined;
      const tags = buildPartyTags(payload);
      const { error } = await sb.from('parties').upsert(
        {
          ...(partyId ? { id: partyId } : {}),
          book_id: bookId,
          type: payload.type,
          name: payload.name,
          phone: payload.phone || null,
          address: payload.address ?? null,
          notes: payload.notes ?? null,
          tags,
          credit_limit_paise: payload.creditLimitPaise ?? null,
          interest_override: payload.interestOverride ?? null,
          reminder_opt_out: payload.reminderOptOut ?? false,
          is_archived: Boolean(payload.isArchived || payload.isDeleted),
        },
        { onConflict: 'id' }
      );
      if (error) throw error;
    } else if (type === 'EDIT_PARTY') {
      if (!isUuid(payload.partyId)) {
        return NextResponse.json({ error: 'Invalid party UUID' }, { status: 400 });
      }
      const { data: existing } = await sb
        .from('parties')
        .select('tags')
        .eq('id', payload.partyId)
        .maybeSingle();
      const preserved = Array.isArray(existing?.tags)
        ? (existing.tags as string[]).filter(
            (t) => t === 'deleted_to_bin' || t === 'archived_only' || t === 'purged_from_ui'
          )
        : [];
      const tags = Array.from(new Set([...buildPartyTags(payload), ...preserved]));
      const { error } = await sb
        .from('parties')
        .update({
          name: payload.name,
          phone: payload.phone || null,
          address: payload.address ?? null,
          tags,
          credit_limit_paise: payload.creditLimitPaise ?? null,
          interest_override: payload.interestOverride ?? null,
        })
        .eq('id', payload.partyId);
      if (error) throw error;
    } else if (type === 'DELETE_PARTY') {
      if (isUuid(payload.partyId)) {
        const { data: existing } = await sb
          .from('parties')
          .select('tags')
          .eq('id', payload.partyId)
          .maybeSingle();
        const prevTags = Array.isArray(existing?.tags)
          ? (existing.tags as string[]).filter((t) => t !== 'archived_only' && t !== 'deleted_to_bin')
          : [];
        prevTags.push('deleted_to_bin');
        const { error } = await sb
          .from('parties')
          .update({ is_archived: true, tags: prevTags })
          .eq('id', payload.partyId);
        if (error) throw error;
      }
    } else if (type === 'ARCHIVE_PARTY') {
      if (isUuid(payload.partyId)) {
        const archived = Boolean(payload.archived);
        const { data: existing } = await sb
          .from('parties')
          .select('tags')
          .eq('id', payload.partyId)
          .maybeSingle();
        const prevTags = Array.isArray(existing?.tags)
          ? (existing.tags as string[]).filter((t) => t !== 'archived_only' && t !== 'deleted_to_bin')
          : [];
        if (archived) {
          prevTags.push('archived_only');
        }
        const { error } = await sb
          .from('parties')
          .update({ is_archived: archived, tags: prevTags })
          .eq('id', payload.partyId);
        if (error) throw error;
      }
    } else if (type === 'PURGE_PARTY') {
      if (isUuid(payload.partyId)) {
        const { data: existing } = await sb
          .from('parties')
          .select('tags')
          .eq('id', payload.partyId)
          .maybeSingle();
        const prevTags = Array.isArray(existing?.tags)
          ? (existing.tags as string[]).filter((t) => t !== 'purged_from_ui')
          : [];
        prevTags.push('purged_from_ui');
        const { error } = await sb
          .from('parties')
          .update({ is_archived: true, tags: prevTags })
          .eq('id', payload.partyId);
        if (error) throw error;
      }
    } else if (type === 'SET_PROMISE_DATE') {
      if (isUuid(payload.partyId)) {
        const rawDate = typeof payload.promiseDate === 'string' ? payload.promiseDate.trim() : '';
        const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(rawDate);
        const yearNum = match ? Number(match[1]) : 0;
        if (rawDate !== '' && (!match || yearNum < 2000 || yearNum > 2100)) {
          return NextResponse.json({ ok: true, skippedInvalidDate: true });
        }
        const { data: existing } = await sb
          .from('parties')
          .select('tags')
          .eq('id', payload.partyId)
          .maybeSingle();
        const prevTags = Array.isArray(existing?.tags)
          ? (existing.tags as string[]).filter((t) => !t.startsWith('promise:'))
          : [];
        if (rawDate) {
          prevTags.push(`promise:${rawDate}`);
        }
        const { error } = await sb
          .from('parties')
          .update({ tags: prevTags })
          .eq('id', payload.partyId);
        if (error) throw error;
      }
    } else if (type === 'ADD_TRANSACTION') {
      const txId = isUuid(payload.id) ? payload.id : undefined;
      const snapshotWithMode = {
        ...(payload.policySnapshot ?? {}),
        ...(payload.paymentMode ? { _paymentMode: payload.paymentMode } : {}),
      };
      const { error } = await sb.from('transactions').upsert(
        {
          ...(txId ? { id: txId } : {}),
          book_id: bookId,
          party_id: payload.partyId,
          direction: payload.direction,
          amount_paise: payload.amountPaise,
          entry_date: payload.entryDate,
          due_date: payload.dueDate ?? payload.entryDate,
          interest_free_till: payload.interestFreeTill ?? payload.entryDate,
          policy_snapshot: snapshotWithMode,
          note: payload.note ?? null,
          bill_photo_path: payload.billPhotoUrl ?? null,
          is_opening_balance: Boolean(payload.isOpeningBalance),
          is_void: Boolean(payload.isVoid),
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      );
      if (error) throw error;
    } else if (type === 'VOID_TRANSACTION') {
      if (isUuid(payload.txId)) {
        const { error } = await sb
          .from('transactions')
          .update({
            is_void: true,
            void_reason: payload.reason,
            updated_at: new Date().toISOString(),
          })
          .eq('id', payload.txId);
        if (error) throw error;
      }
    } else if (type === 'RESTORE_TRANSACTION') {
      if (isUuid(payload.txId)) {
        const keepVoid = Boolean(payload.isVoid);
        const { error } = await sb
          .from('transactions')
          .update({
            is_void: keepVoid,
            void_reason: keepVoid ? (payload.voidReason ?? null) : null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', payload.txId);
        if (error) throw error;
      }
    } else if (type === 'PERMANENT_DELETE_TRANSACTION' || type === 'PURGE_TRANSACTION') {
      if (isUuid(payload.txId)) {
        const archiveReason =
          typeof payload.voidReason === 'string' && payload.voidReason.trim()
            ? payload.voidReason
            : 'ARCHIVED_FROM_UI';
        const { error } = await sb
          .from('transactions')
          .update({
            is_void: true,
            void_reason: type === 'PURGE_TRANSACTION' ? 'PURGED_FROM_UI' : archiveReason,
            updated_at: new Date().toISOString(),
          })
          .eq('id', payload.txId);
        if (error) throw error;
      }
    } else if (type === 'EDIT_TRANSACTION') {
      if (isUuid(payload.txId)) {
        const { error } = await sb
          .from('transactions')
          .update({
            amount_paise: payload.amountPaise,
            entry_date: payload.entryDate,
            note: payload.note ?? null,
            ...(payload.billPhotoUrl !== undefined ? { bill_photo_path: payload.billPhotoUrl ?? null } : {}),
            updated_at: new Date().toISOString(),
          })
          .eq('id', payload.txId);
        if (error) throw error;
      }
    } else if (type === 'IMPORT_OLD_ENTRIES') {
      const newParties = Array.isArray(payload?.newParties) ? payload.newParties : [];
      const removedOpeningTxIds = Array.isArray(payload?.removedOpeningTxIds)
        ? (payload.removedOpeningTxIds as unknown[]).filter(isUuid)
        : [];
      const newTransactions = Array.isArray(payload?.newTransactions)
        ? payload.newTransactions
        : [];

      if (newParties.length > 0) {
        await upsertPartiesInChunks(sb, newParties as Record<string, unknown>[], bookId);
      }
      if (removedOpeningTxIds.length > 0) {
        await markPurgedTxsInChunks(sb, removedOpeningTxIds);
      }
      if (newTransactions.length > 0) {
        await upsertTxsInChunks(sb, newTransactions as Record<string, unknown>[], bookId, true);
      }
    } else if (type === 'BATCH_SYNC') {
      const partiesList = Array.isArray(payload?.parties) ? payload.parties : [];
      const removedOpeningTxIds = Array.isArray(payload?.removedOpeningTxIds)
        ? (payload.removedOpeningTxIds as unknown[]).filter(isUuid)
        : [];
      const txList = Array.isArray(payload?.transactions) ? payload.transactions : [];

      if (partiesList.length > 0) {
        await upsertPartiesInChunks(sb, partiesList as Record<string, unknown>[], bookId);
      }
      if (removedOpeningTxIds.length > 0) {
        await markPurgedTxsInChunks(sb, removedOpeningTxIds);
      }
      if (txList.length > 0) {
        await upsertTxsInChunks(sb, txList as Record<string, unknown>[], bookId, false);
      }
    } else if (type === 'RESTORE_BACKUP') {
      const partiesList = Array.isArray(payload?.parties) ? payload.parties : [];
      const txList = Array.isArray(payload?.transactions) ? payload.transactions : [];
      const adjList = Array.isArray(payload?.adjustments) ? payload.adjustments : [];

      // Overwrite existing server book data cleanly in FK-safe order (no union-merge resurrection)
      const { error: delAdjErr } = await sb.from('adjustments').delete().eq('book_id', bookId);
      if (delAdjErr) throw delAdjErr;

      const { error: delTxErr } = await sb.from('transactions').delete().eq('book_id', bookId);
      if (delTxErr) throw delTxErr;

      const { error: delPartyErr } = await sb.from('parties').delete().eq('book_id', bookId);
      if (delPartyErr) throw delPartyErr;

      if (payload?.book && typeof payload.book === 'object') {
        const b = payload.book as Record<string, unknown>;
        const { error: bookErr } = await sb
          .from('books')
          .update({
            ...(b.name ? { name: String(b.name) } : {}),
            ...(b.shopName ? { shop_name: String(b.shopName) } : {}),
            ...(b.upiId ? { upi_id: resolveUpiId(String(b.upiId)) } : {}),
            ...(b.phone !== undefined ? { phone: b.phone ? String(b.phone) : null } : {}),
            ...(b.defaultPolicy ? { default_policy: b.defaultPolicy } : {}),
          })
          .eq('id', bookId);
        if (bookErr) throw bookErr;
      }

      if (partiesList.length > 0) {
        await upsertPartiesInChunks(sb, partiesList as Record<string, unknown>[], bookId);
      }
      if (txList.length > 0) {
        await upsertTxsInChunks(sb, txList as Record<string, unknown>[], bookId, false);
      }
      if (adjList.length > 0) {
        const validTxIds = new Set(
          txList
            .map((t: Record<string, unknown>) => String(t.id ?? ''))
            .filter(isUuid)
        );
        for (let i = 0; i < adjList.length; i += 200) {
          const chunk = adjList.slice(i, i + 200).map((a: Record<string, unknown>) => ({
            ...(isUuid(a.id) ? { id: a.id } : {}),
            book_id: bookId,
            party_id: a.partyId,
            transaction_id:
              isUuid(a.transactionId) && validTxIds.has(String(a.transactionId))
                ? a.transactionId
                : null,
            type: a.type === 'settlement_discount' ? 'settlement_discount' : 'waiver',
            amount_paise: a.amountPaise,
            reason: String(a.reason || 'Backup adjustment'),
          }));
          const { error: adjErr } = await sb
            .from('adjustments')
            .upsert(chunk, { onConflict: 'id' });
          if (adjErr) throw adjErr;
        }
      }
    } else if (type === 'ADD_WAIVER') {
      const adjId = isUuid(payload.id) ? payload.id : undefined;
      const { error } = await sb.from('adjustments').upsert(
        {
          ...(adjId ? { id: adjId } : {}),
          book_id: bookId,
          party_id: payload.partyId,
          transaction_id: isUuid(payload.transactionId) ? payload.transactionId : null,
          type: payload.type,
          amount_paise: payload.amountPaise,
          reason: payload.reason,
        },
        { onConflict: 'id' }
      );
      if (error) throw error;
    } else if (type === 'UPDATE_POLICY') {
      const { data: existingBook } = await sb
        .from('books')
        .select('default_policy')
        .eq('id', bookId)
        .maybeSingle();
      const existingRawPolicy = (existingBook?.default_policy as Record<string, unknown>) ?? {};
      const nextReminderSchedule = payload.reminderSchedule ?? existingRawPolicy._reminderSchedule;
      const nextMessageSettings = payload.messageSettings ?? existingRawPolicy._messageSettings;
      const policyWithSchedule = {
        ...(payload.policy ?? {}),
        ...(nextReminderSchedule ? { _reminderSchedule: nextReminderSchedule } : {}),
        ...(nextMessageSettings ? { _messageSettings: nextMessageSettings } : {}),
      };
      const { error } = await sb
        .from('books')
        .update({
          default_policy: policyWithSchedule,
          ...(payload.upiId !== undefined ? { upi_id: payload.upiId } : {}),
        })
        .eq('id', bookId);
      if (error) throw error;
    }

    if (body.audit) {
      await sb.from('audit_logs').insert({
        book_id: bookId,
        actor_name: body.audit.actorName,
        action: body.audit.action,
        entity_type: body.audit.entityType,
        entity_id: isUuid(body.audit.entityId) ? body.audit.entityId : null,
        reason: body.audit.details,
      });
    }

    return NextResponse.json({ ok: true, resolvedBookId: bookId });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Write failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
