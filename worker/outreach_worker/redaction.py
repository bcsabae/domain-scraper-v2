from __future__ import annotations

import json
import threading
from urllib.parse import quote, quote_plus

MASK = "***"


def encoded_forms(value: str) -> set[str]:
    return {value, quote(value), quote(value, safe=""), quote_plus(value), json.dumps(value)[1:-1]}


class Redactor:
    def __init__(self) -> None:
        self._secrets: set[str] = set()
        self._lock = threading.Lock()

    def add(self, *values: str | None) -> None:
        forms = {form for value in values if value for form in encoded_forms(value)}
        with self._lock:
            self._secrets.update(forms)

    def redact(self, text: str) -> str:
        with self._lock:
            secrets = sorted(self._secrets, key=len, reverse=True)
        for secret in secrets:
            text = text.replace(secret, MASK)
        return text
