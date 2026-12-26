-- Udhaar Book (उधार बुक) - Initial PostgreSQL Schema & RLS
-- Money is stored in paise (BIGINT). No hard deletes on parties, transactions, adjustments, or audit_logs.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Books (e.g. Premium General Store, Kathua Fresh Online, Wholesale)
CREATE TABLE books (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  shop_name TEXT NOT NULL,
  upi_id TEXT,
  phone TEXT,
  address TEXT,
  default_policy JSONB NOT NULL DEFAULT '{
    "interestEnabled": true,
    "graceValue": 30,
    "graceUnit": "days",
    "graceFrom": "entry_date",
    "ratePercent": 3,
    "ratePeriod": "monthly",
    "interestType": "simple",
    "capType": "percent_of_principal",
    "capValue": 50,
    "minInterestPaise": 0,
    "allocationRule": "interest_first"
  }'::jsonb,
  manager_waiver_limit_paise BIGINT NOT NULL DEFAULT 50000,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Book Members & Roles
CREATE TABLE book_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'manager', 'staff', 'ca')),
  display_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (book_id, user_id)
);

-- 3. Parties (Customers & Suppliers)
CREATE TABLE parties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('customer', 'supplier')),
  name TEXT NOT NULL,
  phone TEXT,
  address TEXT,
  notes TEXT,
  tags TEXT[] DEFAULT '{}',
  credit_limit_paise BIGINT,
  interest_override JSONB,
  reminder_opt_out BOOLEAN NOT NULL DEFAULT false,
  is_archived BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Transactions (You Gave / You Got) - Soft delete only (is_void)
CREATE TABLE transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  party_id UUID NOT NULL REFERENCES parties(id) ON DELETE RESTRICT,
  direction TEXT NOT NULL CHECK (direction IN ('gave', 'got')),
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  entry_date DATE NOT NULL DEFAULT CURRENT_DATE,
  due_date DATE,
  interest_free_till DATE,
  policy_snapshot JSONB,
  note TEXT,
  bill_photo_path TEXT,
  is_opening_balance BOOLEAN NOT NULL DEFAULT false,
  is_void BOOLEAN NOT NULL DEFAULT false,
  void_reason TEXT,
  voided_by UUID REFERENCES auth.users(id),
  voided_at TIMESTAMPTZ,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. Adjustments (Waivers & Settlement Discounts)
CREATE TABLE adjustments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  party_id UUID NOT NULL REFERENCES parties(id) ON DELETE RESTRICT,
  transaction_id UUID REFERENCES transactions(id) ON DELETE RESTRICT,
  type TEXT NOT NULL CHECK (type IN ('waiver', 'settlement_discount')),
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  reason TEXT NOT NULL,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. Customer Public View Links (Signed, revocable)
CREATE TABLE customer_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  party_id UUID NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  is_revoked BOOLEAN NOT NULL DEFAULT false,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. Audit Logs (Append-only)
CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES auth.users(id),
  actor_name TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  before_data JSONB,
  after_data JSONB,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Helper functions for RLS
CREATE OR REPLACE FUNCTION is_member(p_book_id UUID)
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM book_members
    WHERE book_id = p_book_id
      AND user_id = auth.uid()
      AND is_active = true
  );
$$ LANGUAGE sql SECURITY DEFINER STABLE;

CREATE OR REPLACE FUNCTION has_role(p_book_id UUID, p_roles TEXT[])
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM book_members
    WHERE book_id = p_book_id
      AND user_id = auth.uid()
      AND is_active = true
      AND role = ANY(p_roles)
  );
$$ LANGUAGE sql SECURITY DEFINER STABLE;

-- Enable RLS
ALTER TABLE books ENABLE ROW LEVEL SECURITY;
ALTER TABLE book_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE parties ENABLE ROW LEVEL SECURITY;
ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- Policies
CREATE POLICY "books_select" ON books FOR SELECT USING (is_member(id));
CREATE POLICY "books_update" ON books FOR UPDATE USING (has_role(id, ARRAY['owner']));

CREATE POLICY "members_select" ON book_members FOR SELECT USING (is_member(book_id));
CREATE POLICY "members_manage" ON book_members FOR ALL USING (has_role(book_id, ARRAY['owner']));

CREATE POLICY "parties_select" ON parties FOR SELECT USING (is_member(book_id));
CREATE POLICY "parties_insert" ON parties FOR INSERT WITH CHECK (has_role(book_id, ARRAY['owner', 'manager', 'staff']));
CREATE POLICY "parties_update" ON parties FOR UPDATE USING (has_role(book_id, ARRAY['owner', 'manager']));

CREATE POLICY "tx_select" ON transactions FOR SELECT USING (is_member(book_id));
CREATE POLICY "tx_insert" ON transactions FOR INSERT WITH CHECK (has_role(book_id, ARRAY['owner', 'manager', 'staff']));
CREATE POLICY "tx_update" ON transactions FOR UPDATE USING (has_role(book_id, ARRAY['owner', 'manager']));

CREATE POLICY "adj_select" ON adjustments FOR SELECT USING (is_member(book_id));
CREATE POLICY "adj_insert" ON adjustments FOR INSERT WITH CHECK (has_role(book_id, ARRAY['owner', 'manager']));

CREATE POLICY "links_select" ON customer_links FOR SELECT USING (is_member(book_id));
CREATE POLICY "links_manage" ON customer_links FOR ALL USING (has_role(book_id, ARRAY['owner', 'manager']));

CREATE POLICY "audit_select" ON audit_logs FOR SELECT USING (is_member(book_id));
CREATE POLICY "audit_insert" ON audit_logs FOR INSERT WITH CHECK (is_member(book_id));
