PRD: Udhaar Book (उधार बुक) – Smart Credit Ledger (Premium General Store / Kathua Fresh)
Version 1.0 | Prepared for Shivam | Kathua, J&K | Status: Draft for build planning
1. Overview
1.1 Problem
The shop gives udhaar (credit) to many customers. Today the record is in notebooks or in Khatabook, which has no real late-payment discipline: no interest after a grace period, no clear terms told to the customer at the time of giving credit, and weak automatic follow-up. Result: money gets stuck, awkward verbal reminders, and no data on who pays on time.
1.2 Vision
A mobile-first Hindi/Hinglish PWA, inside the Kathua Fresh website/admin, that does everything Khatabook does and adds one clear promise to the customer: Udhaar is free for the grace period; after that, interest applies. You are told this at the time of purchase, in writing, on WhatsApp.
1.3 Main USP
Late-payment interest after a grace period, communicated at entry time. Every You Gave entry sends a WhatsApp receipt showing: amount, date, due date, interest-free till, interest rate after that, and a UPI pay link.
1.4 Goals
• Entry in under 10 seconds (amount, customer, save).
• Reduce overdue amount by 30% in 3 months.
• 90% of credit entries have a due date and a delivered WhatsApp receipt.
• Zero silent edits: every change is traceable.
1.5 Non-goals (v1)
Full accounting software, payroll, loan lending as a business (this is shop credit only), multi-country tax.
1.6 Success metrics
Metric	Target
Average days to collect	down 25%
Reminder to payment conversion	above 20%
Receipts delivered on WhatsApp	above 90%
Customers using self-view link	above 40% of active
Data entry errors fixed via edit	below 3% of entries
2. Users and Roles
Role	Who	Access
Owner	Shivam	Everything, settings, interest rules, staff, backup
Manager	Trusted helper	Entries, reports, waive up to a limit set by Owner
Staff	Counter person	Add entries and payments only; sees limited balances
Accountant/CA	External	Read-only reports and exports
Customer	Udhaar customer	No login; secure link to see own ledger and pay
Permission matrix
Action	Owner	Manager	Staff	CA
Add You Gave / You Got	Yes	Yes	Yes	No
Edit entry	Yes	Yes	Request only	No
Void (soft delete) entry	Yes	Yes	No	No
Change credit limit	Yes	Yes	No	No
Per-customer interest override	Yes	No	No	No
Waive interest / settlement discount	Any	Up to Owner-set limit	No	No
View all reports	Yes	Yes	Own collection only	Yes
Export / backup	Yes	Yes	No	Yes (export)
Manage staff, templates, settings	Yes	No	No	No
3. Feature Scope
3.1 Khatabook-equivalent core
1.  Multiple books (e.g. Premium General Store, Kathua Fresh online, Wholesale) with separate parties and staff.
2.  Parties: customers and suppliers, with name, phone, address, notes, tags.
3.  Entries: You Gave (udhaar given / goods supplied on credit) and You Got (payment received). Supplier side is reversed: You Got = goods received on credit, You Gave = payment made.
4.  Amount, date (editable), note/details, bill photo, voice note.
5.  Running balance per party; dashboard totals You’ll Get and You’ll Give.
6.  Ledger history per party, search by name/phone/amount, sort and filter.
7.  Reminders via WhatsApp, SMS, call.
8.  Reports, PDF ledger download, statement share.
9.  Backup, CSV export, CSV import.
10.  Multi-device sync, notifications.
3.2 Custom features (summary)
#	Feature	Phase
C1	Admin-customizable interest engine	MVP
C2	Due date per entry/customer, overdue ageing	MVP
C3	Auto WhatsApp and SMS reminders with templates	MVP (WhatsApp), SMS MVP+
C4	Admin settings panel (interest, grace, reminder schedule, templates)	MVP
C5	CSV import of customers with opening balance	MVP
C6	Customer self-view link plus UPI pay	MVP
C7	Audit log, no hard delete, edit history	MVP
C8	Hindi/Hinglish UI, mobile-first PWA	MVP
C9	UPI payment auto-entry on confirmation	Phase 2 (needs gateway)
C10	Partial payments, credit limit with blocking	MVP
C11	Daily collection, ageing 30/60/90, top defaulters	MVP
C12	Photo bill, voice note	Photo MVP, voice Phase 2
C13	Offline mode with sync, daily auto backup	Backup MVP, offline Phase 2
C14	Trust score	Phase 2
C15	GST invoice, inventory link	Phase 3
C16	Multi-language templates, festival greetings	Phase 2
C17	CA export, PIN/biometric, role permissions	PIN and roles MVP, CA export Phase 2
C18	Waiver approval, settlement discount	MVP (basic), approval flow Phase 2
4. User Stories
Ledger
• As an owner, I add a customer with name and phone in under 15 seconds so I can start credit immediately.
• As staff, I tap a customer, enter amount, choose You Gave, and save, so billing stays fast.
• As an owner, I see You’ll Get and You’ll Give on the home screen so I know my position at a glance.
• As an owner, I search by name, phone or amount so I can find any entry quickly.
• As an owner, I can change the date of an entry when I forgot to record it that day.
• As an owner, I attach a bill photo so disputes can be settled.
Interest and due dates
• As an owner, I set a default grace of 60 days and 5% monthly interest after that, so rules are consistent.
• As an owner, I override terms for a friendly customer (for example, 90 days, 0%) or a risky one (15 days, 10%).
• As an owner, I choose simple or compound interest and a maximum cap so interest stays fair.
• As an owner, I waive part or all interest when I choose, with a reason recorded.
• As a customer, I get a WhatsApp receipt at purchase time stating due date and interest terms, so there is no surprise later.
Reminders and payment
• As an owner, reminders go out automatically before the due date, on the due date, and at overdue intervals, in a polite tone.
• As a customer, I tap the pay link, pay by UPI, and my balance updates.
• As an owner, I can send a manual reminder with one tap (WhatsApp, SMS, or call).
Control
• As an owner, I can never hard-delete an entry; voiding keeps the record and the reason.
• As an owner, I see who changed what and when.
• As an owner, I block new udhaar for a customer over their credit limit.
• As an owner, I import 300 old customers with opening balances from a CSV in one go.
• As a CA, I get a clean export for filing.
5. Screens (mobile-first, Hinglish labels)
#	Screen	Key elements
S1	Login / PIN	Phone OTP, 4-6 digit PIN, biometric (device)
S2	Book switcher	List of books, add book
S3	Home / Dashboard	Aapko Milega (You’ll Get), Aapko Dena Hai (You’ll Give), Overdue count, Today’s due, Quick Add, Customer/Supplier tabs, search
S4	Party list	Name, balance (red = lena hai, green = dena hai), overdue badge, filters (Overdue, Over limit, Has interest) and sort
S5	Party ledger	Header with balance (principal + interest separately), due date chip, trust badge, entries list, buttons: Maine Diya / Maine Liya, Reminder, Statement
S6	Add entry	Amount keypad, date, due date (auto from policy, editable), note, photo, voice, terms preview, ‘Send WhatsApp receipt’ toggle
S7	Entry detail	Full info, edit history, void with reason, attachments
S8	Party profile	Phone, address, credit limit, interest override, reminder opt-out, share link
S9	Interest summary	Per entry: principal, interest-free till, rate, accrued interest, waive button
S10	Reminders	Scheduled/sent log, manual send, bulk send for overdue
S11	Reports	Daily collection, ageing, top defaulters, interest earned, party-wise, export
S12	Import / Export / Backup	CSV import wizard with validation preview, export, backup history, restore
S13	Admin settings	Interest policy, grace, reminder schedule, templates, UPI ID, QR, shop profile, staff and roles, approval limits
S14	Staff management	Invite, role, permissions, active/inactive
S15	Audit log	Filter by user, party, action, date
S16	Customer view (public link)	Name, balance, due dates, interest terms, ledger, Pay via UPI, download statement
S17	Approvals (Phase 2)	Pending waivers, discounts, edit requests
S18	Invoice / Inventory (Phase 3)	Items, stock, GST bill
Add entry (S6) behaviour
1.  Pick party, amount, You Gave or You Got.
2.  For You Gave, the app pre-fills terms from the policy (per-customer override first, then book default): due date, interest-free till, rate.
3.  Credit limit check: if balance plus new amount exceeds the limit, show Limit paar ho gayi and block (Owner/Manager can override with a reason).
4.  Terms are snapshotted into the entry, so changing the policy later never alters old entries.
5.  On save, send WhatsApp receipt (if customer has a phone and has not opted out).
6. Interest Engine
6.1 Settings (all admin-editable)
Setting	Options
Interest enabled	On/Off (book level), per customer override
Grace period	N days or N months (for example 30 days, 1 month, 2 months)
Grace counted from	Entry date (default) or Due date
Rate	5%, 10%, or custom %
Rate period	Per month or per year
Type	Simple or Compound (compounded monthly)
Interest start date	Auto (end of grace) or manual per entry/customer
Cap	None, or max % of principal, or max amount
Minimum interest	Optional, to avoid tiny amounts
Payment allocation	Oldest entry first; inside entry: interest first then principal (default) or principal first
Waiver limit for Manager	Amount in rupees
6.2 Principles
• Interest is calculated per credit entry on its outstanding principal.
• No interest during grace. Interest starts the day after the interest-free-till date.
• Interest is derived, never typed into the ledger, so it can always be recomputed and audited. Waivers and discounts are separate recorded adjustments.
• All money is stored in paise (integers). Rounding: round half up to whole paise per entry, display in rupees.
• Dates use IST. Days counted as calendar days.
• Policy terms are frozen on each entry at creation (rate, period, type, grace, cap).
6.3 Formulas
Let P = outstanding principal, d = days after interest start, r = rate per month (as decimal).
• Simple, monthly rate: Interest = P x r x (d / 30)
• Simple, yearly rate R: Interest = P x R x (d / 365)
• Compound, monthly: with m = full months elapsed and extra days e, Interest = P x ((1 + r)^m x (1 + r x e/30)) - P
• Cap: Interest = min(Interest, cap)
• Net payable = Principal outstanding + Interest accrued - Interest waived - Settlement discount
6.4 Worked examples
Policy: grace 2 months, 5% per month. Entry: Rs 10,000 on 1 Jan. Interest-free till 1 Mar. Interest starts 2 Mar (examples count whole months from 1 Mar for clarity).
Example 1: Simple interest, paid late
On 1 Jun, interest months = 3. Interest = 10,000 x 5% x 3 = Rs 1,500. Total due = Rs 11,500.
Example 2: Paid inside grace
Customer pays Rs 10,000 on 20 Feb. Interest = Rs 0. Entry closed.
Example 3: Compound monthly
Same entry, compound. On 1 Jun: 10,000 x 1.05^3 = 11,576.25. Interest = Rs 1,576.25.
Example 4: Partial payment (interest first, then principal) On 1 May, interest accrued = 10,000 x 5% x 2 = Rs 1,000. Customer pays Rs 4,000.
• Rs 1,000 goes to interest, Rs 3,000 to principal. Principal left = Rs 7,000.
• From 1 May to 1 Jun, interest = 7,000 x 5% x 1 = Rs 350.
• Due on 1 Jun = 7,000 + 350 = Rs 7,350.
Example 5: Cap
Cap = 20% of principal (Rs 2,000). After 6 months of interest, uncapped = Rs 3,000, so charged = Rs 2,000.
Example 6: Yearly rate
Rs 10,000, 24% per year simple, 45 days after interest start: 10,000 x 24% x 45/365 = Rs 295.89.
Example 7: Waiver
Accrued interest Rs 1,500. Owner waives Rs 500 with reason ‘Regular customer, paid fully’. Net interest = Rs 1,000. Recorded in the audit log and shown on the ledger as a separate Waiver line.
Example 8: Settlement discount
Principal Rs 7,000 + interest Rs 350. Customer clears everything today. Owner gives Rs 350 settlement discount (full interest forgiven). Closing entry: payment Rs 7,000, discount Rs 350, balance 0.
6.5 Edge cases
• Policy change: affects only new entries unless Owner chooses ‘apply to existing open entries from date X’ (logged).
• Backdated entry: interest recomputed from the entry’s own dates automatically.
• Edited amount or date on a past entry: new derived values, old values kept in edit history.
• Payment when no entry is selected: applied by allocation rule; Owner can manually pick which entry it settles.
• Interest disabled for a customer: no accrual, due date and reminders still work.
• Opening balance from CSV: treated as one entry with import date as entry date; admin chooses ‘no interest on opening balance’ (default) or ‘start grace from import date’.
• Customer disputes: a dispute flag pauses interest and reminders until resolved (Phase 2).
7. Reminder and WhatsApp Flow
7.1 Entry-time receipt (the USP)
Sent immediately after every You Gave entry that carries credit terms.
Namaste Rahul ji,
Aaj ka udhaar: Rs 10,000 (12 Dec 2026) - Premium General Store, Kathua.
Bhugtan ki antim tareekh: 11 Feb 2027. Is tareekh tak koi byaaj nahi.
Uske baad 5% prati maah byaaj lagega (simple).
Abhi tak ka total baaki: Rs 14,500.
Pay karein: {upi_link}
Apna khata dekhein: {customer_link}
Dhanyavaad!
The receipt must always show: amount, date, due date, interest-free till, rate and type after grace, total balance, pay link, ledger link.
7.2 Reminder schedule (default, fully editable in admin)
Trigger	Default timing	Tone
Before due	7 days and 2 days before	Friendly heads-up
On due date	9:00 AM IST	Polite reminder with pay link
Overdue	+1, +7, +15, +30 days, then every 15 days	Polite, firm, shows interest accrued
Interest started	Day interest begins	Informational: ‘ab byaaj shuru ho gaya hai’
Payment received	Instant	Thank-you receipt with new balance
Festival	Per calendar	Greeting only, no dues talk
Rules: quiet hours 9 PM to 8 AM, maximum 1 reminder per party per day, stop after payment, respect opt-out, skip parties with dispute flag, minimum balance threshold (for example skip below Rs 50).
7.3 Template variables
{name}, {shop_name}, {amount}, {entry_date}, {due_date}, {interest_free_till}, {rate}, {rate_period}, {interest_type}, {principal_due}, {interest_due}, {total_due}, {days_overdue}, {upi_link}, {customer_link}, {phone}.
7.4 Overdue reminder sample (polite)
Namaste {name} ji, aapka Rs {principal_due} {days_overdue} din se baaki hai. Byaaj ab tak: Rs {interest_due}. Kripya jald bhugtan karein: {upi_link}. Koi dikkat ho to batayein. - {shop_name}
7.5 Delivery flow
1.  Daily scheduler (cron at 8:30 AM IST) builds the list of parties due for a reminder using rules.
2.  For each: render template (language by party preference: Hindi, Hinglish, English).
3.  Send via WhatsApp Business Cloud API using an approved template. If it fails or no WhatsApp, fall back to SMS (DLT-registered template).
4.  Log status: queued, sent, delivered, read, failed (webhook updates).
5.  MVP fallback: ‘Click to send’ button that opens wa.me with the message filled, so the shop can start without API approval.
6.  Call reminder: one tap opens the phone dialer (tel link) and logs ‘call attempted’.
8. Payments (UPI)
• MVP: Pay button opens a UPI deep link (upi://pay with shop VPA, amount, note) and shows the shop QR. Payment is confirmed manually: customer sends screenshot or owner marks ‘You Got’. Honest limit: a plain UPI link cannot tell us whether payment succeeded.
• Phase 2: Payment gateway (Razorpay or Cashfree payment links / UPI collect) with webhook. On success: auto-create You Got entry with gateway reference, apply allocation rule, send thank-you receipt. Duplicate webhooks are ignored using the reference id.
• Partial payment allowed: customer can edit the amount on the pay page (minimum Rs 1) or pick a quick option (Full, Interest only, Custom).
9. Database Schema (PostgreSQL / Supabase)
Conventions: all money in paise (bigint), timestamps in UTC, soft delete only (status and voided_at), every table has book_id for row-level security.
books(id, name, owner_id, currency, timezone, upi_vpa, created_at)
users(id, name, phone, email, pin_hash, language, created_at)
book_members(id, book_id, user_id, role, waiver_limit_paise, active)

parties(id, book_id, type, name, phone, whatsapp_opt_in, language,
  address, notes, tags[], credit_limit_paise, status, trust_score,
  reminders_enabled, dispute_flag, created_by, created_at)
  -- type: customer | supplier

interest_policies(id, book_id, party_id NULL, enabled, grace_value,
  grace_unit, grace_from, rate_bps, rate_period, calc_type,
  cap_type, cap_value, min_interest_paise, allocation_rule,
  effective_from, created_by)
  -- party_id NULL = book default; set = per-customer override

transactions(id, book_id, party_id, kind, amount_paise, txn_date,
  due_date, interest_free_till, rate_bps, rate_period, calc_type,
  cap_type, cap_value, principal_outstanding_paise, note,
  source, status, void_reason, created_by, created_at)
  -- kind: you_gave | you_got | opening_balance | adjustment
  -- source: manual | csv_import | upi_gateway | invoice
  -- terms columns = frozen snapshot of the policy at entry time

payment_allocations(id, payment_txn_id, credit_txn_id,
  to_interest_paise, to_principal_paise, created_at)

interest_adjustments(id, book_id, party_id, credit_txn_id, type,
  amount_paise, reason, requested_by, approved_by, status, created_at)
  -- type: waiver | settlement_discount

interest_snapshots(id, credit_txn_id, as_of_date, principal_paise,
  accrued_paise, waived_paise, created_at)   -- nightly, for reports

attachments(id, txn_id, type, storage_path, duration_sec, created_by)
  -- type: bill_photo | voice_note

reminder_rules(id, book_id, name, trigger, offset_days, channel,
  template_id, enabled)
reminder_templates(id, book_id, name, channel, language, body,
  wa_template_name, approved_status, variables[])
reminder_logs(id, book_id, party_id, rule_id, channel, status,
  provider_msg_id, error, scheduled_at, sent_at)

payment_links(id, book_id, party_id, token, amount_paise, status,
  gateway_ref, paid_at, created_at)
party_share_tokens(id, party_id, token_hash, expires_at, revoked_at,
  last_viewed_at)

import_jobs(id, book_id, file_path, total_rows, ok_rows, error_rows,
  error_report_path, status, created_by, created_at)
backups(id, book_id, type, file_path, size_bytes, created_at)

audit_logs(id, book_id, actor_id, action, entity, entity_id,
  before jsonb, after jsonb, reason, ip, device, created_at)
transaction_versions(id, txn_id, version, data jsonb, edited_by,
  edited_at, reason)

-- Phase 2/3
trust_scores(id, party_id, score, factors jsonb, computed_at)
items(id, book_id, name, hsn, gst_rate, unit, stock_qty, price_paise)
invoices(id, book_id, party_id, number, date, subtotal_paise,
  gst_paise, total_paise, txn_id, pdf_path)
invoice_lines(id, invoice_id, item_id, qty, price_paise, gst_rate)
festival_campaigns(id, book_id, name, date, template_id, audience_filter)
Key constraints
• No DELETE on transactions, parties, adjustments, audit_logs (database rule plus RLS blocks it).
• Edit creates a new row in transaction_versions; the main row shows the latest.
• Party balance = sum of you_gave minus you_got (customers); interest is computed on top.
• Phone unique per book (warn, not block, on duplicate).
10. API (REST, JSON, auth via JWT; customer link uses signed token)
Area	Endpoint	Purpose
Auth	POST /auth/otp, POST /auth/verify, POST /auth/pin	Login
Books	GET/POST /books, GET /books/:id/summary	Books and dashboard totals
Parties	GET/POST /books/:id/parties; GET/PATCH /parties/:id	List (search, filter, sort), create, update
Entries	POST /parties/:id/transactions	Add You Gave or You Got (runs credit limit check, snapshots terms, queues receipt)
Entries	PATCH /transactions/:id; POST /transactions/:id/void	Edit with reason; void with reason
Entries	GET /transactions/:id/history	Edit history
Ledger	GET /parties/:id/ledger?from&to	Entries with running balance and interest
Interest	GET /parties/:id/interest?as_of=date	Per-entry interest breakdown
Interest	POST /interest/preview	Preview terms and amount for given inputs
Interest	POST /transactions/:id/waive; POST /parties/:id/settle	Waiver and settlement discount
Policy	GET/PUT /books/:id/interest-policy; PUT /parties/:id/interest-policy	Admin settings and per-customer override
Reminders	GET/PUT /books/:id/reminder-rules; CRUD /templates	Schedule and templates
Reminders	POST /parties/:id/remind; POST /reminders/bulk	Manual and bulk send
Reminders	POST /webhooks/whatsapp; POST /webhooks/sms	Delivery status
Reports	GET /reports/daily-collection, /ageing, /defaulters, /interest, /party-wise	Reports (JSON or CSV or PDF)
Import	POST /imports (CSV upload), GET /imports/:id, POST /imports/:id/confirm	Validate, preview errors, commit
Export	GET /export/ledger.csv, /export/party/:id.pdf	CSV, PDF
Backup	POST /backups; GET /backups; POST /backups/:id/restore	Backup and restore
Customer view	GET /c/:token (page), GET /c/:token/ledger, POST /c/:token/pay	Public customer link
Payments	POST /webhooks/payments	Gateway webhook (Phase 2)
Staff	CRUD /books/:id/members	Roles and permissions
Audit	GET /audit?actor&entity&from&to	Audit log
Sync	POST /sync/push, GET /sync/pull?since	Offline sync (Phase 2)
Interest function (server and client share the same logic)
computeInterest(entry, payments, asOfDate) -> {principal, accrued, waived, net} is a pure, unit-tested function. Test cases = all 8 examples in section 6.4.
CSV import format
Columns: name, phone, opening_balance, balance_type (you_will_get or you_will_give), type (customer or supplier), credit_limit (optional), due_date (optional), notes (optional). Validation: phone 10 digits (+91 added), duplicate phone flagged, amount numeric, preview screen with row-level errors, downloadable error file, nothing saved until Confirm. Each imported balance becomes an opening_balance transaction (source = csv_import), fully audited and reversible as a batch.
11. Reports
Report	Content
Daily collection	Payments received today, by mode and by staff, total, pending due today
Ageing	Outstanding in 0-30, 31-60, 61-90, 90+ days; aged from last payment date (or entry date if none)
Top defaulters	Ranked by overdue amount and days, with interest accrued
Overdue list	All overdue parties, filter by bucket, one-tap bulk reminder
Interest report	Accrued, collected, waived, discounted
Party-wise statement	Printable PDF/share, date range
Credit exposure	Parties near or over credit limit
CA export	CSV: date, party, type, amount, balance, interest, GST reference
Dashboard cards: You’ll Get, You’ll Give, Overdue amount and count, Due today, Collected today, Interest accrued this month.
12. Security, Offline, Backup, Audit
Security
• Phone OTP login, PIN (and biometric via device where supported), auto-lock after inactivity.
• Role permissions enforced on server and by row-level security, never UI only.
• Customer links: random 32+ char token, read-only, optional expiry, revoke and regenerate, shows only that customer’s data, no phone numbers of others.
• Encryption in transit (HTTPS) and at rest; attachments in private storage with signed URLs.
• Rate limiting on OTP and public links. Personal data handled under India’s DPDP Act: purpose limitation, consent for WhatsApp/SMS, delete-request process that anonymises while keeping accounting records.
Audit and no hard delete
Every create, edit, void, waive, discount, policy change, import, export, login and permission change writes an audit row with who, when, device, before and after. Void needs a reason. A Recycle view shows voided items; Owner can restore.
Offline and sync (Phase 2)
Service worker caches the app shell and recent ledgers; entries made offline are queued locally (IndexedDB) with client-generated ids and timestamps, then pushed on reconnect. Conflict rule: entries are append-only so they merge; edits to the same entry use last-write-wins with both versions kept in history. Offline entries show a ‘Sync pending’ badge; WhatsApp receipts send after sync.
Backup
Daily automatic backup at 2 AM IST (full database dump plus ledger CSV per book), 30 days retention, manual backup anytime, download from settings, restore requires Owner PIN and is audited. Optional copy to the Owner’s Google Drive (Phase 2).
13. Non-functional Requirements and Tech Stack
Area	Requirement
Platform	Next.js PWA, installable, works on low-end Android
Backend	Supabase (Postgres, Auth, Storage, RLS), edge functions and scheduled jobs for reminders and nightly snapshots (same stack as your other projects)
Messaging	WhatsApp Business Cloud API (via a BSP or direct), SMS via a DLT-registered Indian provider
Payments	UPI deep link now; Razorpay/Cashfree in Phase 2
Performance	Ledger opens under 1.5 s on 4G; entry save under 1 s
Language	Hindi (Devanagari), Hinglish, English; switch in settings
Accessibility	Large tap targets, high contrast for red/green balances plus labels and icons
Reliability	99.5% uptime; daily backup; job retries with idempotency keys
Scale	5,000 parties, 200,000 entries per book without slowdown
14. Khatabook Parity Checklist
Feature	Covered by	Phase
Customers and suppliers	S3-S5, parties table	MVP
You Gave / You Got	S6	MVP
Edit transaction date	S6/S7, versioned	MVP
Notes and attachments	S6, attachments	MVP
Balance and dashboard totals	S3	MVP
Ledger history	S5	MVP
Search (name, phone, amount)	S3/S4	MVP
Sort and filter	S4	MVP
Reminder via WhatsApp / SMS / call	S10, section 7	MVP
Collect payment link	S16, payment_links	MVP (UPI link), auto-confirm Phase 2
Download ledger PDF	S11	MVP
Customer statement share	S5/S11	MVP
Reports	S11	MVP
Backup, export, import CSV	S12	MVP
Multiple books	S2	MVP
Staff roles	S14	MVP
Recycle / audit	S15	MVP
Multi-device sync	Cloud-first web app	MVP
Notifications (push)	Web push and in-app	Phase 2
Offline mode	Section 12	Phase 2
15. MVP vs Phase 2 vs Phase 3
MVP (build first, target 6-8 weeks solo with AI help)
1.  Auth with PIN, books, roles (Owner, Manager, Staff).
2.  Parties, You Gave / You Got, running balance, dashboard totals, search, filter, sort.
3.  Credit limit check and blocking.
4.  Interest engine: grace, rate, monthly/yearly, simple/compound, cap, per-customer override, waiver (Owner/Manager), settlement discount.
5.  Due dates and overdue list with ageing from last payment.
6.  WhatsApp entry receipt and reminders (start with click-to-send, then Cloud API), editable templates and schedule.
7.  Customer view link with UPI deep link and QR.
8.  Partial payments with allocation rule.
9.  Reports: daily collection, ageing 30/60/90, top defaulters.
10.  CSV import and export, ledger PDF, daily auto backup.
11.  Audit log, soft delete, edit history, bill photo.
12.  Hindi/Hinglish UI, mobile-first PWA.
Phase 2 (weeks 9-16)
SMS fallback with DLT, payment gateway with auto entry, offline mode with sync, voice note entry, trust score, approval workflow for waivers and edits, multi-language templates, festival greetings, push notifications, CA export pack, dispute flag, Google Drive backup.
Phase 3
GST invoice, inventory link (stock reduce on credit sale), biometric via native wrapper, supplier payables reminders, WhatsApp chatbot (‘balance batao’), analytics and credit risk insights, link with Kathua Fresh online orders (cash on delivery to udhaar).
16. Trust Score (Phase 2 definition)
Score 0-100, recomputed nightly. Start at 60 for new customers.
• Plus: payments within grace, full settlements, long history, regular activity.
• Minus: days overdue, interest incurred, broken promises, partial-only payments, over-limit attempts. Labels: 80+ Trusted (green), 50-79 Average (yellow), below 50 Risky (red). Used for: suggested credit limit, suggested policy, warnings on add entry. Always shown as guidance, owner decides.
17. Risks, Compliance and Open Questions
Risk	Mitigation
Charging interest on shop credit can be regulated (money-lending laws and state rules, rate limits)	Check with a local lawyer or CA before launch; keep rates reasonable, disclose terms in writing at entry (already the USP), keep cap setting on
WhatsApp needs approved templates and customer opt-in	Collect opt-in at party creation; start with click-to-send; submit templates early
SMS in India needs DLT registration and templates	Register early (takes days); treat SMS as fallback
Customers disliking interest	Friendly wording, generous default grace, easy waiver, ‘regular customer’ override
UPI payment cannot be auto-confirmed without a gateway	Manual confirm in MVP; gateway in Phase 2
Data loss or tampering	Soft delete, audit, daily backup, role limits
Staff misuse (fake discounts)	Waiver limits, approvals, audit alerts
Decisions to confirm
1.  Default grace and rate (suggested start: 30 days grace, 3% per month simple)?
2.  Does grace count from entry date or due date?
3.  Should interest apply to existing old balances after import, or only new udhaar?
4.  Payment allocation: interest first (suggested) or principal first?
5.  Which WhatsApp route first: click-to-send, or Cloud API through a provider?
6.  How many staff will use it at launch?
18. Build Order (simple step-by-step)
1.  Database schema and RLS, auth, roles.
2.  Parties and ledger with balances.
3.  Interest function with unit tests (the 8 examples).
4.  Add entry flow with terms snapshot, credit limit, receipt message.
5.  Customer view link and UPI pay.
6.  Reminder scheduler and templates.
7.  Reports, CSV import/export, backup.
8.  Audit log and polish in Hinglish.
9.  Test with 10 real customers for 2 weeks, fix, then roll out to all.
19. Final Tech Stack and Architecture
This section is the confirmed stack and replaces the stack table in section 13 wherever they differ.
Layer	Choice	How it is used here
Framework	Next.js (App Router), React, TypeScript	Server components for ledger pages, route handlers for API and webhooks, strict TypeScript types shared with the database
Styling and UI	Tailwind CSS, Lucide Icons	Mobile-first, large tap targets, red/green balances with icons and labels
Animation	Framer Motion	Light touches only: sheet slide-ups, balance count, success tick; respect reduced-motion setting
Client state	Zustand	Active book, draft entry, filters, offline queue, UI language, lock state
Database	Supabase PostgreSQL	Schema from section 9, money in paise, nightly snapshot jobs
Auth	Supabase Auth with custom phone OTP and PIN flow	See 19.1
Security	Row Level Security	Every table scoped by book membership and role, see 19.2
Files	Supabase Storage	Private buckets for bill photos, voice notes, backups, import files, signed URLs
Messaging	WhatsApp Business API and an Indian SMS gateway	Receipts, reminders, OTP; delivery webhooks
Hosting	Vercel	Preview deploys per branch, production on main, Vercel Cron for schedulers
PWA	Web manifest, service worker, IndexedDB	Installable, offline shell, queued entries, see section 12
19.1 Custom phone OTP and PIN flow
1.  User enters phone number. Server route generates a 6-digit OTP, stores only its hash with a 5-minute expiry, and sends it by SMS (or WhatsApp).
2.  User enters OTP. Server verifies, then creates or finds the Supabase user for that phone and issues a normal Supabase session (using the admin API on the server only; the service role key never reaches the browser).
3.  First login: user sets a 4 to 6 digit PIN. PIN is hashed (argon2 or bcrypt) on the server, never stored on the device in plain form.
4.  Next opens: PIN unlock on the same device. OTP is needed only for a new device, forgot PIN, or after long inactivity.
5.  Safety: 5 wrong PINs or 5 wrong OTPs lock the account for 15 minutes; OTP resend limit of 3 per 10 minutes per phone and per IP; every login and lockout goes to the audit log.
6.  Staff are invited by phone number from the Owner; they sign in with the same OTP and PIN flow and get only their assigned role.
7.  Customers never log in. They use the signed, revocable link from section 10.
19.2 Row Level Security design
• Helper functions in the database: is_member(book_id) and has_role(book_id, roles).
• Policies: a user can read or write a row only if they are an active member of that row’s book; role decides write rights (for example, Staff can insert transactions but not update policies).
• Transactions, parties, adjustments and audit logs have no DELETE policy at all.
• Customer link pages are served by a server route that looks up the token hash and returns only that customer’s data; customers never get direct database access.
• Service role key is used only in server routes and scheduled jobs.
19.3 Suggested project structure
• app/(auth) for login, OTP, PIN
• app/(app)/[bookId]/ for dashboard, parties, ledger, reports, settings
• app/c/[token] for the public customer view
• app/api/ for route handlers: transactions, reminders, imports, webhooks (whatsapp, sms, payments), cron
• lib/interest for the pure interest function with unit tests
• lib/supabase for server and browser clients
• store/ for Zustand stores
• messages/ for Hindi, Hinglish and English UI strings
19.4 Scheduled jobs
Job	When (IST)	Does
Reminder run	8:30 AM daily	Builds and sends due reminders
Interest snapshot	1:30 AM daily	Writes interest_snapshots for reports
Backup	2:00 AM daily	Database export and CSV per book to private storage
Trust score (Phase 2)	3:00 AM daily	Recomputes scores
Festival greetings (Phase 2)	10:00 AM on festival days	Sends campaign messages
Note: Vercel Cron limits depend on the Vercel plan, so check the plan limits first. If needed, run the same jobs from Supabase scheduled functions instead.
20. App Name Options
Name	Good	Watch out
PremiumKhata	Matches the store name and the domain, builds trust with existing customers	Tied to one shop; harder if you later offer it to others
KathuaKhata	Local identity, easy to say	Locks the brand to Kathua
KhataFresh	Links to the Kathua Fresh brand	Sounds like groceries only
UdaarBook	Clear meaning (credit book), works anywhere	Too close to Khatabook style, weaker local feel
HisabKitab	Familiar Hindi phrase, works for any shop type	Very common phrase, name may be taken by other apps
Chosen name: Udhaar Book (उधार बुक). This is the app and PRD name. It is simple Hindi, clear in meaning (credit book), and works for any shop type. The app lives at khata.premiumstorekathua.shop, and the Udhaar Book name can show in the logo, WhatsApp receipts and customer link page.
Before finalizing any name: search the app stores and the web, check the .com/.in domain, and avoid using the words Khatabook or Khata Book in the name, as Khatabook is an existing registered brand.
21. Deployment and Domain
21.1 Addresses
Purpose	URL
App	https://khata.premiumstorekathua.shop
Customer view link	https://khata.premiumstorekathua.shop/c/{token}
WhatsApp webhook	https://khata.premiumstorekathua.shop/api/webhooks/whatsapp
SMS delivery webhook	https://khata.premiumstorekathua.shop/api/webhooks/sms
Payment webhook (Phase 2)	https://khata.premiumstorekathua.shop/api/webhooks/payments
21.2 Domain setup steps
1.  Create a Vercel project for this app and connect the GitHub repo.
2.  In Vercel project settings, Domains, add khata.premiumstorekathua.shop.
3.  At the domain registrar or DNS host, add a CNAME record: name khata, value as shown by Vercel (usually cname.vercel-dns.com). Do not change the main domain’s nameservers, so the existing site keeps working.
4.  Wait for verification; Vercel issues the HTTPS certificate automatically.
5.  In Supabase, set Site URL and allowed redirect URLs to the khata subdomain, and add the same origin to allowed origins.
6.  Set the same URL in WhatsApp, SMS and payment provider webhook settings.
21.3 Environments
Environment	Vercel	Supabase
Development	Local	Separate dev project
Preview	Branch deploys	Dev project (never production data)
Production	main branch on khata subdomain	Production project
Environment variables (server only unless marked public): SUPABASE_URL (public), SUPABASE_ANON_KEY (public), SUPABASE_SERVICE_ROLE_KEY, WHATSAPP_TOKEN, WHATSAPP_PHONE_ID, WHATSAPP_VERIFY_TOKEN, SMS_API_KEY, SMS_SENDER_ID, OTP_HASH_SECRET, LINK_TOKEN_SECRET, CRON_SECRET, PAYMENT_KEYS (Phase 2).
21.4 Deployment safety
• Cookies scoped to the khata subdomain only, so the main shop website cannot read ledger sessions.
• Security headers: HSTS, strict Content Security Policy, no framing, referrer policy; customer link pages marked noindex.
• Cron and webhook routes require a secret or signature check.
• Database migrations kept in the repo and applied in order; restore test of a backup before launch.
• Error monitoring and uptime alert (for example Sentry and a simple uptime ping).
21.5 Launch checklist
1.  Complete DNS and HTTPS on the khata subdomain.
2.  Apply schema and RLS; test each role (Owner, Manager, Staff) can only do what the matrix allows.
3.  Run the 8 interest examples as automated tests.
4.  Submit WhatsApp templates and SMS DLT templates (start early, approval takes time).
5.  Import real customers with CSV into a test book first, check totals match the notebook.
6.  Pilot with 10 customers for 2 weeks, then roll out to all.
7.  Take a backup and test a restore before going live.