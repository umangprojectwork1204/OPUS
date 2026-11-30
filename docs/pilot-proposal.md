# Pilot proposal — template (Phase 13)

> Template to adapt for a specific company. Replace everything in [brackets]. Do not promise savings before they are measured.

## 1. Goal
Test whether OPUS reduces manual effort and improves traceability in [Company]'s incoming-invoice process for [scope, e.g. one plant / one supplier group], **without** connecting to production systems or making payments.

## 2. Scope
| In scope | Out of scope |
|---|---|
| [N] historical or anonymised invoices (XRechnung, ZUGFeRD, PDF) | live ERP posting, payments |
| Export of purchase orders and goods receipts as CSV/JSON (sandbox data) | real personal data unless a DPA is signed |
| [2–5] users in roles clerk / approver / finance manager | changes to [Company]'s approval policy |
| CSV / mock-ERP export of approved invoices | certification or compliance claims |

## 3. Setup (free / self-hosted)
- OPUS runs on [Company]'s infrastructure or a dedicated test VM; data stays in [location].
- Local AI model (no third-party AI provider) — optional.
- Duration: [4–6] weeks: week 1 setup, weeks 2–5 usage, week 6 evaluation.

## 4. Success metrics (measured, baseline first)
| Metric | Method | Target (agree upfront) |
|---|---|---|
| Field extraction accuracy | sample of [100] fields vs. manual entry | [≥ x %] |
| Straight-through rate | share routed to approval without correction | baseline → [y %] |
| Review time per exception | timed on comparable cases, before vs. with OPUS | [−z %] |
| Correct PO/GR match decisions | labelled sample | [≥ x %] |
| Audit completeness | share of invoices with full event history | 100 % |
| User feedback | short survey | — |

## 5. Responsibilities
| Topic | [Company] | OPUS team |
|---|---|---|
| Test data, PO/GR extracts | ✔ | |
| Infrastructure | ✔ (or agreed VM) | setup support |
| Configuration (tolerances, thresholds) | approve | implement |
| Training (1 h per role) | | ✔ |
| Evaluation | jointly | jointly |

## 6. Data protection & security
DPA if any personal data is used; synthetic/anonymised data preferred. Access via named accounts only; audit log available to [Company]'s auditor role. Security overview: `docs/security.md`; known limitations: `docs/release-checklist.md`.

## 7. Exit
At the end, all data is deleted or handed over (backup files) within [10] working days; deletion is confirmed in writing. No obligation to continue.
