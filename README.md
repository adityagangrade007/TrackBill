# TrackBill

GST billing, inventory and payment tracking for Indian small businesses.

**Stack:** React 19 (Vite) · Express · SQLite (Node's built-in `node:sqlite`, so **Node ≥ 22.13** is required) · no paid services.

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
npm test         # server: 27 unit/API tests (in-memory DB) · client: 4 tests incl. client/server tax-maths parity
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
- Expenses, company logo, print / save as PDF
- **Share:** public read-only link per document (can be turned off), WhatsApp and email-app buttons
- **Reports:** GST summary, rate-wise and HSN summaries, B2B list, sales/purchases by party and item, receivables/payables, stock value; CSV export of core data

## Limitations
- **E-invoice (IRN) and e-way bill are demo-only** — numbers are randomly generated. Real filing needs GST portal credentials or a GSP API.
- No automatic email sending or password reset yet (needs an email service).
- Data lives in a local SQLite file (`server/trackbill.db`); see the deployment notes before hosting on a platform with an ephemeral disk.

## Configuration
See `server/.env.example`. In production `JWT_SECRET` is mandatory (the server refuses to start without it).
