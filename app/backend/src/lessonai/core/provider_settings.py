"""Atomic, revision-guarded storage for provider Connection/Assignment config (ADR 0015).

Lives in the per-machine config dir (`lessonai.core.signing.config_dir()`, same place as
`signing.key`) — not the repo, not `app/backend/data/`: this config is **machine-local** scope,
matching ADR 0015 ("Connection... phạm vi máy cục bộ"). No secret VALUE is ever written here;
a connection's `secret_ref` only names an environment variable the machine owner manages.

This module does I/O only — no Pydantic schema, no business validation (ADR 0015 file list:
"core/provider_settings.py: I/O cấu hình atomic và revision; không import Pydantic schema ở
tầng trên"). `services/provider_settings.py` is the layer above that validates and resolves.
"""
import json
import os
import secrets
import threading
from pathlib import Path
from typing import Any

from lessonai.core.signing import config_dir

FILE_NAME = "provider_settings.json"
_lock = threading.RLock()  # write() calls read() while already holding the lock


class ConfigConflict(RuntimeError):
    """`expected_revision` is stale. `.current` holds the live config to merge onto and retry."""

    def __init__(self, current: dict[str, Any]):
        super().__init__("expected_revision không khớp cấu hình hiện tại")
        self.current = current


def _path() -> Path:
    return config_dir() / FILE_NAME


def _empty() -> dict[str, Any]:
    return {"revision": 0, "connections": [], "assignments": []}


def read() -> dict[str, Any]:
    """Return the current config, or the empty one (revision 0) if none was ever written."""
    with _lock:
        try:
            with open(_path(), "r", encoding="utf-8") as handle:
                return json.load(handle)
        except FileNotFoundError:
            return _empty()


def write(expected_revision: int, connections: list[dict], assignments: list[dict]) -> dict[str, Any]:
    """Replace the config, failing with `ConfigConflict` if `expected_revision` is stale.

    Guards against two tabs/processes clobbering each other's edits, the same concern
    `signing.py` has for the key file — but a plain `os.replace` is enough here (no
    cross-process creation race to resolve), since the content itself carries the revision.
    """
    path = _path()
    with _lock:
        current = read()
        if current["revision"] != expected_revision:
            raise ConfigConflict(current)
        new_config = {"revision": expected_revision + 1, "connections": connections, "assignments": assignments}
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        staging = path.with_name(f".{path.name}.{secrets.token_hex(8)}.tmp")
        with open(staging, "w", encoding="utf-8") as handle:
            json.dump(new_config, handle, ensure_ascii=False, indent=2)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(staging, path)
        return new_config
