# Changelog

## 0.1.0 — 2026-11-29 — Demo 1
- Landing page (product, how it works, Germany, AI principles, roadmap).
- App: dashboard, invoices list, invoice detail (document preview, extracted data with evidence and confidence, checks, PO match, history), approvals queue, upload, purchase orders, audit log, settings.
- XRechnung UBL + CII parser; 11 deterministic validation rules (DE-AP-1.0.0); two-way PO matching with tolerances.
- Role switcher (AP Clerk, Approver, Finance Manager, Admin), approval threshold, separation of duties.
- Hash-chained audit log with verification; CSV export with formula-injection guard.
- Dark mode, command palette (Ctrl/⌘ K), responsive layout.
- 22 unit tests (money, rules, matching, permissions, CSV).
