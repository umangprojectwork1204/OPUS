# Privacy & data protection — working drafts

> **Draft for discussion, not legal advice.** These documents must be reviewed by a qualified data-protection adviser before any real personal data is processed.

## Personal data processed
| Category | Examples | Source | Purpose |
|---|---|---|---|
| User accounts | name, business e-mail, role, sign-in times, IP address in audit log | customer admin | access control, accountability |
| Invoice contacts | supplier contact names, e-mail/phone in invoices, sender address of intake e-mails | suppliers | invoice processing |
| Bank data | supplier IBAN (from structured invoices) | suppliers | payment preparation by the customer's ERP |
| Free text | comments, correction reasons, justifications | users | workflow documentation |

## Likely roles (to be confirmed)
For a SaaS deployment, the customer is typically **controller** and the OPUS operator **processor** (Art. 28 GDPR) → a data processing agreement is required. For a self-hosted deployment, the customer operates OPUS itself.

## Technical and organisational measures (implemented)
- Tenant isolation in application and database (row-level security).
- Least-privilege roles, separation of duties, session revocation, account lockout.
- Passwords hashed with Argon2id; API keys stored as SHA-256 hashes only; connector secrets encrypted (Fernet).
- Append-only, hash-chained audit log; access to the full log limited to manager/admin/auditor.
- Data minimisation in the UI (e-mail addresses visible only to user administrators).
- Local AI option: documents are not sent to third-party AI providers. Customer data is not used for model training.
- Logs contain route templates and correlation IDs, not request bodies or tokens.
- Backups with checksums; restore tested.

## Open items
- Retention: documents carry a `retain_until` date (default 10 years, configurable); an automated deletion/anonymisation job is **not yet implemented**.
- Data-subject requests (access/erasure) for user accounts: manual process; erasure conflicts with statutory retention of accounting records must be assessed.
- Sub-processors depend on the hosting choice (none required for self-hosting).
- DPIA: decide with the adviser whether required for the actual deployment.
- TLS, disk encryption and physical security depend on the hosting environment.
