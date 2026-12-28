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

export async function GET(req: Request) {
  try {
    const sb = getAdminClient();
    const { searchParams } = new URL(req.url);
    const light = searchParams.get('light') === '1';
    const auditOnly = searchParams.get('audit') === '1';
    const partyBillsId = searchParams.get('partyBills');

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

    const txQuery = light
      ? sb
          .from('transactions')
          .select(
            'id,book_id,party_id,direction,amount_paise,entry_date,due_date,interest_free_till,policy_snapshot,note,is_opening_balance,is_void,void_reason,created_at,updated_at'
          )
          .or('void_reason.is.null,void_reason.neq.PURGED_FROM_UI')
          .order('created_at', { ascending: false })
      : sb.from('transactions').select('*').order('created_at', { ascending: false });

    const partiesQuery = light
      ? sb
          .from('parties')
          .select(
            'id,book_id,type,name,phone,address,tags,credit_limit_paise,interest_override,reminder_opt_out,is_archived,created_at'
          )
          .order('created_at', { ascending: true })
      : sb.from('parties').select('*').order('created_at', { ascending: true });

    const [booksRes, partiesRes, txRes, adjRes, auditRes] = await Promise.all([
      sb.from('books').select('*').order('created_at', { ascending: true }),
      partiesQuery,
      txQuery,
      sb.from('adjustments').select('*').order('created_at', { ascending: false }),
      light
        ? Promise.resolve({ data: [], error: null })
        : sb.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(80),
    ]);

    if (booksRes.error) throw booksRes.error;
    if (partiesRes.error) throw partiesRes.error;
    if (txRes.error) throw txRes.error;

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
        parties: partiesRes.data ?? [],
        transactions: txRes.data ?? [],
        adjustments: adjRes.data ?? [],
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

export async function POST(req: Request) {
  try {
    const sb = getAdminClient();
    const body = await req.json();
    const { type, payload } = body;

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
        },
        { onConflict: 'id' }
      );
      if (error) throw error;
    } else if (type === 'VOID_TRANSACTION') {
      if (isUuid(payload.txId)) {
        const { error } = await sb
          .from('transactions')
          .update({ is_void: true, void_reason: payload.reason })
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
        const partyRows = newParties.map((p: Record<string, unknown>) => ({
          ...(isUuid(p.id) ? { id: p.id } : {}),
          book_id: bookId,
          type: p.type === 'supplier' ? 'supplier' : 'customer',
          name: String(p.name || 'Customer'),
          phone: p.phone ? String(p.phone) : null,
          address: p.address ?? null,
          tags: buildPartyTags({
            gstin: typeof p.gstin === 'string' ? p.gstin : undefined,
            dueDate: typeof p.dueDate === 'string' ? p.dueDate : undefined,
            promiseDate: typeof p.promiseDate === 'string' ? p.promiseDate : undefined,
            messageLanguage: typeof p.messageLanguage === 'string' ? p.messageLanguage : undefined,
          }),
          credit_limit_paise: p.creditLimitPaise ?? null,
          interest_override: p.interestOverride ?? null,
          reminder_opt_out: Boolean(p.reminderOptOut),
          is_archived: false,
        }));
        const { error: partyErr } = await sb
          .from('parties')
          .upsert(partyRows, { onConflict: 'id' });
        if (partyErr) throw partyErr;
      }

      if (removedOpeningTxIds.length > 0) {
        for (let i = 0; i < removedOpeningTxIds.length; i += 100) {
          const chunk = removedOpeningTxIds.slice(i, i + 100);
          const { error: remErr } = await sb
            .from('transactions')
            .update({ is_void: true, void_reason: 'PURGED_FROM_UI' })
            .in('id', chunk);
          if (remErr) throw remErr;
        }
      }

      if (newTransactions.length > 0) {
        for (let i = 0; i < newTransactions.length; i += 200) {
          const chunk = newTransactions.slice(i, i + 200).map((t: Record<string, unknown>) => ({
            ...(isUuid(t.id) ? { id: t.id } : {}),
            book_id: bookId,
            party_id: t.partyId,
            direction: t.direction === 'got' ? 'got' : 'gave',
            amount_paise: t.amountPaise,
            entry_date: t.entryDate,
            due_date: t.dueDate ?? t.entryDate,
            interest_free_till: t.interestFreeTill ?? t.entryDate,
            policy_snapshot: t.policySnapshot ?? {},
            note: t.note ?? null,
            bill_photo_path: null,
            is_opening_balance: false,
            is_void: false,
          }));
          const { error: txErr } = await sb
            .from('transactions')
            .upsert(chunk, { onConflict: 'id' });
          if (txErr) throw txErr;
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
