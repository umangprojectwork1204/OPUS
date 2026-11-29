# OPUS

**AI-assisted invoice processing and approval automation, built for German businesses.**

OPUS captures incoming invoices, checks them with transparent deterministic rules, matches them to purchase orders and routes exceptions to the right people. People approve, and every step is recorded in a tamper-evident audit trail.

> **Status: Demo 1 (frontend prototype).** Runs entirely in the browser on synthetic data. No backend, no real users, no real invoices. Not legally certified; not affiliated with SAP or any ERP vendor.

## What works today

| Area | In the demo |
|---|---|
| Intake | Upload XRechnung **UBL** and **CII** XML (deterministic parsing) and PDF (stored; manual capture). Size, type and content-signature checks; DOCTYPE/XXE refused. |
| Validation | 11 versioned rules (`DE-AP-1.0.0`): required fields, VAT ID format, line sums, net + VAT = gross, VAT per rate, rates, dates, duplicates, supplier master data, extraction confidence. |
| Matching | Two-way PO match with configurable price/quantity tolerances and plain-language explanations. |
| Workflow | Exception queue → correction (original value + reason kept) → send to approval → approve / return / reject. |
| Controls | 4 roles, approval limit with Finance Manager above threshold, separation of duties (whoever edits cannot approve). |
| Audit | Append-only, hash-chained event log with verification and JSON export. |
| Export | CSV (semicolon, German decimals, formula-injection guard). |
| UX | Dashboard, ⌘K/Ctrl K command palette, dark mode, responsive down to 360 px, keyboard focus states. |

## Try the flow (2 minutes)

1. Open the demo. You start as **Lena Fischer (AP Clerk)**.
2. **Upload** and process the sample *CII · price variance*. It lands in *Needs review* with a PO mismatch.
3. Open it, read **Checks** and **PO match**, then **Send to approval** with a justification.
4. Switch role (top right) to **Jonas Weber (Approver)** and approve it.
5. Try approving **INV-1015** (€46k) as Jonas. It is blocked, and only Miriam Koch (Finance Manager) can approve it.
6. Back as Lena, **Invoices → Export approved** downloads the CSV.
7. Open **Audit log** to see every step, hash-chained.

## Run locally (free)

Requirements: Node.js 20+.

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # unit tests (money, rules, matching, permissions, CSV)
npm run typecheck
npm run build      # static site in ./out
npm run preview    # serve ./out locally
```

## Deploy for free

The build output (`out/`) is plain static files. Any of these free tiers work:

- **Vercel (Hobby)**: import the GitHub repo; framework "Next.js"; no settings needed. (Hobby is for non-commercial use.)
- **Cloudflare Pages**: build command `npm run build`, output directory `out`.
- **Netlify**: build command `npm run build`, publish directory `out`.
- **GitHub Pages**: upload the `out/` folder. Needs a `basePath` if served from a sub-path.

## Tech stack (all free / open source)

Next.js 16 (static export) · React 19 · TypeScript (strict) · Tailwind CSS 4 · lucide-react icons · Vitest.

## Project layout

```
src/
  app/                 routes: landing page (/), app (/app/...)
  components/          UI building blocks (design system)
  lib/
    money.ts           integer-cent arithmetic
    validation.ts      deterministic rules (versioned)
    matching.ts        two-way PO matching
    xinvoice.ts        XRechnung UBL/CII parser
    permissions.ts     role/action checks, separation of duties
    store.tsx          demo state, audit hash chain, CSV export
    seed.ts            synthetic demo data
public/samples/        sample XRechnung-style files
docs/                  planning documents (source of truth)
```

## Important limitations

- Demo data lives in `localStorage`. "Security" checks run in the browser and are **illustrative only**; the real enforcement point is the planned backend.
- XML is parsed, but **not** validated against the official XRechnung schematron (KoSIT validator, planned).
- No AI extraction yet. PDFs require manual entry.
- Nothing here is legal, tax or accounting advice.
