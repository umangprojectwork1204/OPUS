"""Optional connector to the official KoSIT validator running in daemon mode.

The KoSIT validator (free, open source, Java) validates XRechnung against XSD and schematron using the
official configuration. Run it locally, e.g.:

    java -jar validator-<version>-standalone.jar -s scenarios.xml -r <config-dir> -D -H 0.0.0.0 -P 8081

and set OPUS_KOSIT_URL=http://localhost:8081/ . OPUS posts the XML and reads the report.
If the URL is not configured or the validator is unreachable, OPUS records that the official
validation was not performed — it never pretends a document was validated.
"""

import logging
from dataclasses import dataclass

import httpx
from defusedxml import ElementTree as SafeET

from ..config import get_settings

log = logging.getLogger("opus.kosit")


@dataclass
class KositReport:
    performed: bool
    valid: bool | None
    messages: list[dict]
    error: str = ""


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def parse_report(xml: bytes) -> tuple[bool | None, list[dict]]:
    root = SafeET.fromstring(xml, forbid_dtd=True)
    valid_attr = root.get("valid")
    valid = None if valid_attr is None else valid_attr.lower() == "true"
    messages = []
    for el in root.iter():
        name = _local(el.tag)
        if name == "message":
            messages.append({"code": el.get("code", ""), "level": el.get("level", ""), "text": (el.text or "").strip()[:500]})
        elif name == "failed-assert":
            text = "".join(t.strip() for t in el.itertext())[:500]
            messages.append({"code": el.get("id", ""), "level": el.get("flag", "error"), "text": text})
        elif name in ("accept", "reject") and valid is None:
            valid = name == "accept"
    return valid, messages[:100]


def validate(xml: bytes, client: httpx.Client | None = None, url: str | None = None) -> KositReport:
    url = url if url is not None else get_settings().kosit_url
    if not url:
        return KositReport(False, None, [], "KoSIT validator not configured")
    try:
        c = client or httpx.Client(timeout=30)
        r = c.post(url, content=xml, headers={"Content-Type": "application/xml"})
        if r.status_code not in (200, 406, 422):
            return KositReport(False, None, [], f"Validator returned HTTP {r.status_code}")
        valid, messages = parse_report(r.content)
        if valid is None:
            valid = r.status_code == 200
        return KositReport(True, valid, messages)
    except (httpx.HTTPError, SafeET.ParseError) as e:
        log.warning("KoSIT validation unavailable: %s", e)
        return KositReport(False, None, [], f"Validator unreachable: {type(e).__name__}")
