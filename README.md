# TrackBill

GST billing, inventory and payment tracking for Indian small businesses.

**Stack:** React 19 (Vite) · Express · PostgreSQL (embedded PGlite in development, [Supabase](https://supabase.com) in production) · no paid services. Node ≥ 22.

## Quick start
```bash
npm run install:all
cp server/.env.example server/.env   # optional in development
npm run server                       # API  → http://localhost:4000
npm run client                       # app  → http://localhost:5173 (proxies /api to :4000)
npm run seed                         # optional demo data: demo@trackbill.in / demo123 (API must be running)
```

## Quality checks
```bash
npm run check    # lint + all tests + production build (also runs in GitHub Actions)
npm run lint
npm test         # server: 39 unit/API tests (in-memory DB) · client: 14 tests incl. client/server tax-maths parity
```

## Features
- Landing page, signup/login (JWT), per-business data isolation
- **Team & roles:** owner, admin, accountant (read-only + payments/expenses), staff (no delete/reports/settings), enforced on the server
- Customers, vendors, items/services (HSN/SAC, GST rate, units, stock, low-stock alerts)
- **Documents:** tax invoice, quotation, proforma, delivery challan, credit note, purchase order, purchase bill, debit note, with per-type prefix / next number / terms / due days
- **GST:** CGST+SGST vs IGST from your state and place of supply; GST, Composition (Bill of Supply) and Non-GST schemes; discounts, round-off, amount in words
- Automatic stock movement (reversed on edit/delete); conversions (quotation/proforma/challan → invoice, PO → purchase bill)
- Part/full payments, overdue tracking, ageing buckets, customer/vendor statements
- **Platform super admin:** created from `SUPERADMIN_EMAIL` / `SUPERADMIN_PASSWORD`; sees all businesses and usage stats, can suspend/reactivate a business (blocks its whole team) and set a temporary password for locked-out users
- **Bulk import** of customers, vendors and items from CSV (template download, forgiving column names, duplicates skipped, per-row error report)
- Expenses, company logo, print / save as PDF, **duplicate** any document
- **Fast by design:** dashboard and reports run their queries in parallel (one database round trip instead of ~30), lists are paged, responses are gzip-compressed, hashed assets are cached for a year and each screen loads on demand
- **Share:** public read-only link per document (can be turned off), WhatsApp and email-app buttons
- **Reports:** GST summary, rate-wise and HSN summaries, B2B list, sales/purchases by party and item, receivables/payables, stock value; **every report table has an Export CSV button**, plus CSV export of core data

## Limitations
- **E-invoice (IRN) and e-way bill are demo-only** — numbers are randomly generated. Real filing needs GST portal credentials or a GSP API.
- No automatic email sending or password reset yet (needs an email service).
- In development data lives in a local embedded Postgres (`server/.pgdata`). In production set `DATABASE_URL` to your Supabase connection string (use the pooler string, Render cannot reach Supabase's direct IPv6-only host), otherwise data is lost when a free host restarts (the server logs a warning, and `/api/health` shows `"db":"local-file"`; with Supabase it shows `"db":"postgres"`).
- Moving an existing Turso database to Supabase: `cd server && TURSO_DATABASE_URL=... TURSO_AUTH_TOKEN=... DATABASE_URL=... node scripts/turso-to-postgres.js` (start the server once against the new database first so the tables exist).

## Configuration
See `server/.env.example`. In production `JWT_SECRET` is mandatory (the server refuses to start without it).

## Keeping the free hosting awake

Render's free plan puts the app to sleep after about 15 minutes without visits, so the next visit can take around 30 seconds. A free monitor avoids that:
create a free account at uptimerobot.com, add an HTTP(s) monitor for `https://YOUR-SITE/api/health` with a 5 minute interval. The health check also runs a database query, which keeps a free Supabase project from being paused for inactivity.
Render's free allowance (750 hours a month) covers one always-on service. Supabase's free database holds 500 MB; invoices are small, so this lasts a long time.

## AI assistant for quotations (free)

On **New quotation** an **AI** button opens a chat in the bottom-right corner. The user types, for example, "quotation for Rahul, 10 chairs at 500, 18% GST" and the form is filled in for review (nothing is saved until they press Save). Follow-ups such as "make GST 12%" update the same form.
It uses a free AI service. Set any of `GEMINI_API_KEY` (aistudio.google.com), `GROQ_API_KEY` (console.groq.com), `MISTRAL_API_KEY` (console.mistral.ai) or `OPENROUTER_API_KEY` (openrouter.ai), none needs a card. Services with a key are tried in that order until one answers. Gemini details: create a key at aistudio.google.com (Get API key, no card) and set `GEMINI_API_KEY` on the server. `GEMINI_MODEL` is optional (default `gemini-2.5-flash`).
Only the typed request and the lines already on the form are sent to Google. The free tier has request limits, so each business is limited to 20 requests an hour and 100 a day.
