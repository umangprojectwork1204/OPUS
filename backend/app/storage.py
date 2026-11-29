"""Phase 3 — object storage abstraction. Local filesystem now; S3-compatible (MinIO/AWS) later.

Keys are generated server-side (tenant/yyyy/mm/uuid) — user-supplied file names never touch the path,
which rules out path traversal. Files are written once and never overwritten."""

import os
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Protocol

from .config import get_settings


class Storage(Protocol):
    def put(self, tenant_id: uuid.UUID, data: bytes, suffix: str) -> str: ...
    def get(self, key: str) -> bytes: ...


class LocalStorage:
    def __init__(self, root: str):
        self.root = Path(root).resolve()
        self.root.mkdir(parents=True, exist_ok=True)

    def _path(self, key: str) -> Path:
        p = (self.root / key).resolve()
        if self.root not in p.parents:
            raise ValueError("Invalid storage key.")
        return p

    def put(self, tenant_id: uuid.UUID, data: bytes, suffix: str) -> str:
        now = datetime.now(timezone.utc)
        safe_suffix = suffix if suffix in (".xml", ".pdf") else ".bin"
        key = f"{tenant_id}/{now:%Y/%m}/{uuid.uuid4().hex}{safe_suffix}"
        path = self._path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o640)  # write-once
        with os.fdopen(fd, "wb") as f:
            f.write(data)
        return key

    def get(self, key: str) -> bytes:
        return self._path(key).read_bytes()


_storage: Storage | None = None


def get_storage() -> Storage:
    global _storage
    if _storage is None:
        _storage = LocalStorage(get_settings().storage_dir)
    return _storage


def set_storage(storage: Storage) -> None:
    global _storage
    _storage = storage
