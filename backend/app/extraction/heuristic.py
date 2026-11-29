"""Rule-based extractor for text PDFs (German and English labels). Free, deterministic, explainable.
Confidence reflects how a value was found; arithmetic consistency raises confidence of amounts."""

import re

from .base import AMOUNT, ExtractionResult, FieldValue, parse_amount, parse_any_date

DATE = r"(\d{1,2}\.\d{1,2}\.\d{4}|\d{4}-\d{2}-\d{2})"
SEP = r"\s*[:#]?\s*"

PATTERNS: dict[str, list[str]] = {
    "invoice_number": [
        rf"(?:Rechnungs-?\s?(?:nummer|nr\.?)|Rechnung\s+Nr\.?|Invoice\s+(?:No\.?|Number)){SEP}([A-Z0-9][A-Z0-9\-/_.]{{2,39}})",
    ],
    "issue_date": [rf"(?:Rechnungsdatum|Invoice\s+date|Datum|Date){SEP}{DATE}"],
    "due_date": [rf"(?:Fällig(?:keit)?(?:\s+am)?|Zahlbar\s+bis|Due\s+date|Payable\s+by){SEP}{DATE}"],
    "supplier_vat_id": [rf"(?:USt-?\s?Id(?:Nr|ent)?\.?(?:-Nr\.?)?|USt-ID|VAT\s+(?:ID|No\.?)){SEP}([A-Z]{{2}}\s?[0-9A-Z]{{8,12}})"],
    "po_number": [rf"(?:Ihre\s+Bestellung|Bestell(?:nummer|nr\.?|ung)|PO\s+(?:Number|No\.?)|Purchase\s+order){SEP}([A-Z0-9][A-Z0-9\-/]{{3,39}})"],
    "net_cents": [rf"(?:Netto(?:betrag)?|Summe\s+netto|Nettosumme|Net\s+total|Subtotal){SEP}(?:EUR\s*)?{AMOUNT}"],
    "vat_cents": [rf"(?:USt\.?|MwSt\.?|Umsatzsteuer|VAT)(?:\s*\d{{1,2}}(?:,\d+)?\s*%)?{SEP}(?:EUR\s*)?{AMOUNT}"],
    "gross_cents": [
        rf"(?:Gesamtbetrag|Rechnungsbetrag|Brutto(?:betrag)?|Zu\s+zahlen|Total\s+due|Amount\s+due|Grand\s+total){SEP}(?:EUR\s*)?{AMOUNT}",
        rf"(?:^|\n)\s*(?:Gesamt|Total){SEP}(?:EUR\s*)?{AMOUNT}",
    ],
}


class HeuristicExtractor:
    name = "heuristic-1.0"

    def extract(self, text: str) -> ExtractionResult:
        res = ExtractionResult(method=self.name)
        if not text.strip():
            res.warnings.append("No text layer found (scanned image?). Manual capture required.")
            return res

        for field, pats in PATTERNS.items():
            for pat in pats:
                m = re.search(pat, text, flags=re.IGNORECASE)
                if not m:
                    continue
                raw = m.group(1).strip()
                if field.endswith("_cents"):
                    val = parse_amount(raw)
                elif field.endswith("_date"):
                    val = parse_any_date(raw)
                else:
                    val = raw.replace(" ", "") if field == "supplier_vat_id" else raw
                if val is not None:
                    res.fields[field] = FieldValue(val, 0.88, f"PDF text · label match “{m.group(0)[:40].strip()}”")
                break

        if "supplier_vat_id" not in res.fields:
            m = re.search(r"\bDE\s?\d{9}\b", text)
            if m:
                res.fields["supplier_vat_id"] = FieldValue(m.group(0).replace(" ", ""), 0.7, "PDF text · first DE VAT pattern")

        # Letterhead: first meaningful line that looks like a company name
        for line in (ln.strip() for ln in text.splitlines()):
            if re.search(r"\b(GmbH|AG|KG|SE|UG|e\.K\.|OHG|Ltd|Inc)\b", line) and len(line) < 120:
                res.fields["supplier_name"] = FieldValue(line, 0.75, "PDF text · letterhead (legal form detected)")
                break

        # Cross-check: arithmetic agreement makes amounts much more trustworthy
        n, v, g = (res.get(k) for k in ("net_cents", "vat_cents", "gross_cents"))
        if n is not None and v is not None and g is not None and n + v == g:
            for k in ("net_cents", "vat_cents", "gross_cents"):
                res.fields[k].confidence = 0.97
                res.fields[k].source += " · net+VAT=gross ✓"
        elif n is not None and g is not None and v is None:
            res.fields["vat_cents"] = FieldValue(g - n, 0.6, "Derived: gross − net")
        return res
