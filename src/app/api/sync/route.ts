import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error('Missing Supabase environment variables');
  }
  return createClient(url, key);
}

export async function GET() {
  try {
    const sb = getAdminClient();
    const [booksRes, partiesRes, txRes, adjRes, auditRes] = await Promise.all([
      sb.from('books').select('*').order('created_at', { ascending: true }),
      sb.from('parties').select('*').eq('is_archived', false).order('created_at', { ascending: true }),
      sb.from('transactions').select('*').order('created_at', { ascending: false }),
      sb.from('adjustments').select('*').order('created_at', { ascending: false }),
      sb.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(100),
    ]);

    if (booksRes.error) throw booksRes.error;

    // Seed default book on first run if empty
    let books = booksRes.data ?? [];
    if (books.length === 0) {
      const { data: inserted, error: seedErr } = await sb
        .from('books')
        .insert({
          name: 'Premium General Store',
          shop_name: 'Premium General Store, Kathua',
          upi_id: 'shivam@upi',
          phone: '9876543210',
        })
        .select('*');
      if (seedErr) throw seedErr;
      books = inserted ?? [];
    }

    return NextResponse.json({
      books,
      parties: partiesRes.data ?? [],
      transactions: (txRes.data ?? []).filter(
        (t: { void_reason?: string | null }) => t.void_reason !== 'ARCHIVED_FROM_UI'
      ),
      adjustments: adjRes.data ?? [],
      auditLogs: auditRes.data ?? [],
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Sync failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const sb = getAdminClient();
    const body = await req.json();
    const { type, payload } = body;

    } else if (type === 'ADD_PARTY') {
      const { error } = await sb.from('parties').insert({
        id: payload.id,
        book_id: payload.bookId,
        type: payload.type,
        name: payload.name,
        phone: payload.phone,
        address: payload.address ?? null,
        credit_limit_paise: payload.creditLimitPaise ?? null,
        interest_override: payload.interestOverride ?? null,
        reminder_opt_out: payload.reminderOptOut ?? false,
      });
      if (error) throw error;
    } else if (type === 'EDIT_PARTY') {
      const { error } = await sb
        .from('parties')
        .update({
          name: payload.name,
          phone: payload.phone,
          credit_limit_paise: payload.creditLimitPaise ?? null,
          interest_override: payload.interestOverride ?? null,
        })
        .eq('id', payload.partyId);
      if (error) throw error;
    } else if (type === 'DELETE_PARTY') {
      const { error } = await sb
        .from('parties')
        .update({ is_archived: true })
        .eq('id', payload.partyId);
      if (error) throw error;
    } else if (type === 'ADD_TRANSACTION') {
      const { error } = await sb.from('transactions').insert({
        id: payload.id,
        book_id: payload.bookId,
        party_id: payload.partyId,
        direction: payload.direction,
        amount_paise: payload.amountPaise,
        entry_date: payload.entryDate,
        due_date: payload.dueDate,
        interest_free_till: payload.interestFreeTill,
        policy_snapshot: payload.policySnapshot,
        note: payload.note ?? null,
        bill_photo_path: payload.billPhotoUrl ?? null,
        is_void: false,
      });
      if (error) throw error;
    } else if (type === 'VOID_TRANSACTION') {
      const { error } = await sb
        .from('transactions')
        .update({ is_void: true, void_reason: payload.reason })
        .eq('id', payload.txId);
      if (error) throw error;
    } else if (type === 'RESTORE_TRANSACTION') {
      const { error } = await sb
        .from('transactions')
        .update({ is_void: false, void_reason: null })
        .eq('id', payload.txId);
      if (error) throw error;
    } else if (type === 'PERMANENT_DELETE_TRANSACTION') {
      // Keep in Supabase as backup, hide from main UI
      const { error } = await sb
        .from('transactions')
        .update({ is_void: true, void_reason: 'ARCHIVED_FROM_UI' })
        .eq('id', payload.txId);
      if (error) throw error;
    } else if (type === 'EDIT_TRANSACTION') {
      const { error } = await sb
        .from('transactions')
        .update({
          amount_paise: payload.amountPaise,
          entry_date: payload.entryDate,
          note: payload.note ?? null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', payload.txId);
      if (error) throw error;
    } else if (type === 'ADD_WAIVER') {
      const { error } = await sb.from('adjustments').insert({
        id: payload.id,
        book_id: payload.bookId,
        party_id: payload.partyId,
        transaction_id: payload.transactionId,
        type: payload.type,
        amount_paise: payload.amountPaise,
        reason: payload.reason,
      });
      if (error) throw error;
    } else if (type === 'UPDATE_POLICY') {
      const { error } = await sb
        .from('books')
        .update({
          default_policy: payload.policy,
          ...(payload.upiId !== undefined ? { upi_id: payload.upiId } : {}),
        })
        .eq('id', payload.bookId);
      if (error) throw error;
    }

    if (body.audit) {
      await sb.from('audit_logs').insert({
        book_id: body.audit.bookId,
        actor_name: body.audit.actorName,
        action: body.audit.action,
        entity_type: body.audit.entityType,
        entity_id: body.audit.entityId,
        reason: body.audit.details,
      });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Write failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
