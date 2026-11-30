"""Email intake: parse an RFC 822 message (.eml) and hand each invoice attachment to the normal pipeline.

Used by the HTTP endpoint (for mail gateways that forward raw messages) and by the IMAP poller.
The message body is never interpreted as instructions; only XML/PDF attachments are processed.
"""

import email
import email.policy
from dataclasses import dataclass, field
from email.utils import parseaddr

MAX_MESSAGE_BYTES = 25 * 1024 * 1024
MAX_ATTACHMENTS = 20
ALLOWED_EXT = (".xml", ".pdf")


@dataclass
class ParsedMail:
    message_id: str
    sender: str
    subject: str
    attachments: list[tuple[str, bytes]] = field(default_factory=list)
    skipped: list[str] = field(default_factory=list)


class MailError(ValueError):
    pass


def parse_message(raw: bytes) -> ParsedMail:
    if len(raw) > MAX_MESSAGE_BYTES:
        raise MailError("Message exceeds the 25 MB limit.")
    msg = email.message_from_bytes(raw, policy=email.policy.default)
    sender = parseaddr(str(msg.get("From", "")))[1].lower()
    if not sender or "@" not in sender:
        raise MailError("Message has no valid sender address.")
    message_id = str(msg.get("Message-ID", "")).strip()[:300]
    if not message_id:
        raise MailError("Message has no Message-ID header.")
    out = ParsedMail(message_id=message_id, sender=sender, subject=str(msg.get("Subject", ""))[:300])
    for part in msg.iter_attachments():
        name = (part.get_filename() or "").strip()
        if not name.lower().endswith(ALLOWED_EXT):
            out.skipped.append(name or "(unnamed part)")
            continue
        if len(out.attachments) >= MAX_ATTACHMENTS:
            out.skipped.append(f"{name} (attachment limit reached)")
            continue
        payload = part.get_payload(decode=True) or b""
        out.attachments.append((name, payload))
    return out


def sender_allowed(sender: str, allowed_domains: list[str]) -> bool:
    if not allowed_domains:
        return True
    domain = sender.rsplit("@", 1)[-1]
    return any(domain == d.lower().lstrip("@") or domain.endswith("." + d.lower().lstrip("@")) for d in allowed_domains)
