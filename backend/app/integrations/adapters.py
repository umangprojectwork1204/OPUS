"""Phase 11 — vendor-neutral ERP/accounting adapters.

Every adapter implements the same contract: export a batch of approved invoices and report, per invoice,
whether it was accepted and under which external reference. Core business logic never depends on a
specific ERP. Real ERP connectors (e.g. a customer's sandbox) are added as new adapters behind this
interface only after explicit authorization — OPUS does not claim any vendor certification.
"""

import ipaddress
import json
import socket
import time
from dataclasses import dataclass, field
from typing import Protocol
from urllib.parse import urlparse

import httpx

from ..config import get_settings
from ..domain.money import cents_to_str
from .secrets import sign


@dataclass
class ExportItem:
    invoice_id: str
    invoice_number: str
    supplier_name: str
    supplier_vat_id: str
    issue_date: str
    due_date: str
    currency: str
    net: str
    vat: str
    gross: str
    po_number: str
    approved_by: str
    approved_at: str


@dataclass
class ExportOutcome:
    ok: bool
    references: dict[str, str] = field(default_factory=dict)  # invoice_id -> external reference
    rejected: dict[str, str] = field(default_factory=dict)    # invoice_id -> reason
    error: str = ""
    retryable: bool = True


class ErpAdapter(Protocol):
    kind: str

    def export(self, job_id: str, items: list[ExportItem], attempt: int) -> ExportOutcome: ...


def item_from_invoice(inv, approved_by: str) -> ExportItem:
    return ExportItem(
        invoice_id=inv.display_id, invoice_number=inv.invoice_number, supplier_name=inv.supplier_name,
        supplier_vat_id=inv.supplier_vat_id, issue_date=inv.issue_date.isoformat() if inv.issue_date else "",
        due_date=inv.due_date.isoformat() if inv.due_date else "", currency=inv.currency,
        net=cents_to_str(inv.net_cents), vat=cents_to_str(inv.vat_cents), gross=cents_to_str(inv.gross_cents),
        po_number=inv.po_number, approved_by=approved_by,
        approved_at=inv.decided_at.isoformat() if inv.decided_at else "",
    )


class MockErpAdapter:
    """Simulated ERP sandbox. Deterministic: validates mandatory data, assigns document numbers,
    and can be configured to fail the first N attempts to exercise retries and dead-lettering."""

    kind = "mock_erp"

    def __init__(self, config: dict):
        self.fail_first = int(config.get("fail_first_attempts", 0))
        self.company_code = str(config.get("company_code", "1000"))[:10]

    def export(self, job_id: str, items: list[ExportItem], attempt: int) -> ExportOutcome:
        if attempt <= self.fail_first:
            return ExportOutcome(False, error=f"Mock ERP temporarily unavailable (simulated, attempt {attempt}).")
        out = ExportOutcome(True)
        for n, it in enumerate(items, start=1):
            if not it.supplier_vat_id or not it.invoice_number:
                out.rejected[it.invoice_id] = "Mandatory field missing for posting (vendor VAT ID / invoice number)."
                continue
            digits = int(job_id.replace("-", "")[:6], 16) % 100000
            out.references[it.invoice_id] = f"{self.company_code}-51{digits:05d}{n:03d}"
        return out


def check_outbound_url(url: str) -> str | None:
    """SSRF guard for webhooks. Returns an error message or None."""
    u = urlparse(url)
    prod = get_settings().is_production()
    if u.scheme not in ("https", "http") or not u.hostname:
        return "URL must start with https://"
    if prod and u.scheme != "https":
        return "Only https:// webhooks are allowed in production."
    if prod:
        try:
            for info in socket.getaddrinfo(u.hostname, None):
                ip = ipaddress.ip_address(info[4][0])
                if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
                    return "Webhook target resolves to a private or internal address."
        except socket.gaierror:
            return "Webhook host cannot be resolved."
    return None


class WebhookAdapter:
    """Generic REST/webhook export: signed JSON POST (HMAC-SHA256, timestamp, idempotency key)."""

    kind = "webhook"

    def __init__(self, config: dict, secret: str, client: httpx.Client | None = None):
        self.url = config.get("url", "")
        self.secret = secret
        self.client = client or httpx.Client(timeout=get_settings().webhook_timeout_seconds, follow_redirects=False)

    def export(self, job_id: str, items: list[ExportItem], attempt: int) -> ExportOutcome:
        if err := check_outbound_url(self.url):
            return ExportOutcome(False, error=err, retryable=False)
        body = json.dumps({"event": "invoices.approved_export", "job_id": job_id,
                           "invoices": [it.__dict__ for it in items]}, ensure_ascii=False, sort_keys=True).encode()
        ts = str(int(time.time()))
        headers = {"Content-Type": "application/json", "X-OPUS-Timestamp": ts, "X-OPUS-Signature": sign(self.secret, ts, body),
                   "Idempotency-Key": job_id, "User-Agent": "OPUS-Webhook/1.0"}
        try:
            r = self.client.post(self.url, content=body, headers=headers)
        except httpx.HTTPError as e:
            return ExportOutcome(False, error=f"Webhook not reachable: {type(e).__name__}")
        if r.status_code >= 500 or r.status_code == 429:
            return ExportOutcome(False, error=f"Receiver error HTTP {r.status_code}")
        if r.status_code >= 400:
            return ExportOutcome(False, error=f"Receiver rejected the request: HTTP {r.status_code}", retryable=False)
        refs: dict[str, str] = {}
        try:
            data = r.json()
            refs = {str(k): str(v)[:60] for k, v in (data.get("references") or {}).items()}
        except (ValueError, AttributeError):
            pass
        return ExportOutcome(True, references={it.invoice_id: refs.get(it.invoice_id, f"WH-{job_id[:8]}") for it in items})


def build(kind: str, config: dict, secret: str, client: httpx.Client | None = None) -> ErpAdapter:
    if kind == "mock_erp":
        return MockErpAdapter(config)
    if kind == "webhook":
        return WebhookAdapter(config, secret, client)
    raise ValueError(f"Unknown adapter kind {kind}")
