"""Secret handling for integrations: API keys (hash only) and encrypted connector secrets."""

import base64
import hashlib
import hmac
import secrets
import uuid

from cryptography.fernet import Fernet, InvalidToken

from ..config import get_settings

KEY_PREFIX = "opk"


def _fernet() -> Fernet:
    digest = hashlib.sha256(get_settings().secret_key.encode()).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt(plain: str) -> str:
    return _fernet().encrypt(plain.encode()).decode() if plain else ""


def decrypt(token: str) -> str:
    if not token:
        return ""
    try:
        return _fernet().decrypt(token.encode()).decode()
    except InvalidToken as e:
        raise RuntimeError("Connector secret cannot be decrypted (wrong OPUS_SECRET_KEY?)") from e


def new_api_key(tenant_id: uuid.UUID) -> tuple[str, str, str]:
    """Returns (full key shown once, display prefix, sha256 hash). The tenant id is embedded so the key
    can be resolved under row-level security without a cross-tenant lookup."""
    secret = secrets.token_urlsafe(32)
    key = f"{KEY_PREFIX}_{tenant_id.hex}_{secret}"
    return key, f"{KEY_PREFIX}_…{secret[-6:]}", hash_key(key)


def hash_key(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


def parse_tenant(key: str) -> uuid.UUID | None:
    parts = key.split("_", 2)
    if len(parts) != 3 or parts[0] != KEY_PREFIX:
        return None
    try:
        return uuid.UUID(hex=parts[1])
    except ValueError:
        return None


def sign(secret: str, timestamp: str, body: bytes) -> str:
    """Webhook signature: HMAC-SHA256 over '<timestamp>.<body>'."""
    mac = hmac.new(secret.encode(), timestamp.encode() + b"." + body, hashlib.sha256).hexdigest()
    return f"sha256={mac}"


def verify_signature(secret: str, timestamp: str, body: bytes, signature: str, now: int, tolerance_s: int = 300) -> bool:
    """For receivers: constant-time comparison plus replay window."""
    try:
        if abs(now - int(timestamp)) > tolerance_s:
            return False
    except ValueError:
        return False
    return hmac.compare_digest(sign(secret, timestamp, body), signature)
