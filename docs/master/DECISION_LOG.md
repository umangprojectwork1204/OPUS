# Decision log

Status values: **Proposed** · **Accepted** · **Superseded**.
The project owner did not answer the discovery questions before development started. The decisions below were taken by Claude as *defaults* and are marked **Proposed** until the owner confirms them.

| ID | Date | Decision | Status |
|---|---|---|---|
| ADR-0001 | 2026-11-29 | Zero-cost constraint: only free tiers and open-source tools | Accepted (owner request) |
| ADR-0002 | 2026-11-29 | Demo 1 is a static, browser-only Next.js app with synthetic data | Proposed |
| ADR-0003 | 2026-11-29 | Target segment: German Mittelstand manufacturer, AP team 2–10 | Proposed |
| ADR-0004 | 2026-11-29 | Formats: XRechnung UBL + CII first; PDF manual capture; ZUGFeRD and OCR/AI later | Proposed |
| ADR-0005 | 2026-11-29 | Two-way PO match in MVP; three-way later | Proposed |
| ADR-0006 | 2026-11-29 | Approval model: Approver up to threshold, Finance Manager above; separation of duties | Proposed |
| ADR-0007 | 2026-11-29 | Canonical module IDs follow thread registry 00–15 | Proposed |

---

## ADR-0001 — Zero-cost constraint
**Context:** The owner asked to build now and to spend nothing.
**Decision:** Use only open-source libraries and free hosting tiers. Hosting: Vercel Hobby / Cloudflare Pages / Netlify (static). Future backend candidates on free tiers: Supabase (Postgres + Auth + Storage, EU region available), or a self-hosted FastAPI + Postgres in Docker for local use.
**Consequences:** Free tiers have usage limits, project pausing (Supabase pauses inactive free projects) and, for Vercel Hobby, a non-commercial-use restriction. Before any pilot with a real company, the hosting choice must be revisited.

## ADR-0002 — Static browser-only Demo 1
**Context:** Need a demonstrable product quickly at zero cost, without handling real data.
**Options:** (a) full stack now (FastAPI/Postgres); (b) Next.js + Supabase; (c) static frontend with in-browser domain logic.
**Decision:** (c). Domain logic (`money`, `validation`, `matching`, `xinvoice`, `permissions`) is written as pure TypeScript modules so it can move behind an API later unchanged or be ported.
**Consequences:** No real authentication or tenant isolation; permission checks are illustrative. Must not be presented as secure or multi-tenant. Next step is a backend phase.

## ADR-0003 … ADR-0006
See the discovery recommendations in the planning conversation (D1–D4). They were implemented as defaults so the owner can react to working software; any change will be handled as a change request.

## ADR-0007 — Canonical module IDs
**Decision:** Use the thread registry IDs (00 Master HQ … 15 DevOps) everywhere. The PDF's §5 module table numbering is superseded.
