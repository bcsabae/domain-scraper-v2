from __future__ import annotations

import base64
import json
import threading
from collections import OrderedDict
from urllib.parse import quote, quote_plus

MASK = "***"
MAX_MASKED_VALUES = 256


def base64_forms(value: str) -> set[str]:
    data = value.encode("utf-8")
    padded = {base64.b64encode(data).decode("ascii"), base64.urlsafe_b64encode(data).decode("ascii")}
    return padded | {form.rstrip("=") for form in padded}


def encoded_forms(value: str) -> set[str]:
    return {
        value,
        quote(value),
        quote(value, safe=""),
        quote_plus(value),
        json.dumps(value)[1:-1],
    } | base64_forms(value)


def forms_of(values: tuple[str | None, ...]) -> frozenset[str]:
    return frozenset(form for value in values if value for form in encoded_forms(value))


class Redactor:
    def __init__(self, max_values: int = MAX_MASKED_VALUES) -> None:
        self._max_values = max_values
        self._pinned: set[str] = set()
        self._recent: OrderedDict[str, frozenset[str]] = OrderedDict()
        self._slots: dict[str, frozenset[str]] = {}
        self._lock = threading.Lock()

    def pin(self, *values: str | None) -> None:
        forms = forms_of(values)
        with self._lock:
            self._pinned.update(forms)

    def add(self, *values: str | None) -> None:
        with self._lock:
            for value in values:
                if not value:
                    continue
                self._recent[value] = forms_of((value,))
                self._recent.move_to_end(value)
            while len(self._recent) > self._max_values:
                self._recent.popitem(last=False)

    def replace(self, slot: str, *values: str | None) -> None:
        forms = forms_of(values)
        with self._lock:
            self._slots[slot] = forms

    def redact(self, text: str) -> str:
        with self._lock:
            secrets = set(self._pinned).union(*self._recent.values(), *self._slots.values())
        for secret in sorted(secrets, key=len, reverse=True):
            text = text.replace(secret, MASK)
        return text
