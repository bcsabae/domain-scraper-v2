from __future__ import annotations

import threading
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass

import httpx

from .errors import ApiUnavailable, LoginRejected
from .redaction import Redactor
from .transport import NO_DEADLINE, Deadline, json_body, send

MAX_REFRESH_MARGIN_SECONDS = 60
SESSION_SLOT = "supabase_session"
LOGIN_REJECTED_STATUSES = frozenset({httpx.codes.BAD_REQUEST, httpx.codes.UNAUTHORIZED, httpx.codes.FORBIDDEN})


@dataclass(frozen=True)
class Tokens:
    access_token: str
    refresh_token: str
    expires_at: float
    refresh_at: float


class AuthSession:
    def __init__(
        self,
        http: httpx.Client,
        base_url: str,
        publishable_key: str,
        email: str,
        password: str,
        redactor: Redactor,
        clock: Callable[[], float] = time.time,
    ) -> None:
        self._http = http
        self._token_url = f"{base_url}/auth/v1/token"
        self._publishable_key = publishable_key
        self._email = email
        self._password = password
        self._redactor = redactor
        self._clock = clock
        self._tokens: Tokens | None = None
        self._lock = threading.Lock()
        redactor.pin(password)

    @property
    def logged_in(self) -> bool:
        tokens = self._tokens
        return tokens is not None and self._clock() < tokens.expires_at

    def access_token(self, deadline: Deadline = NO_DEADLINE) -> str:
        with self._locked(deadline):
            if self._tokens is None:
                self._tokens = self._login(deadline)
            elif self._clock() >= self._tokens.refresh_at:
                self._tokens = self._refresh(self._tokens, deadline)
            return self._tokens.access_token

    def renew_after_rejection(self, rejected_token: str, deadline: Deadline = NO_DEADLINE) -> str:
        with self._locked(deadline):
            if self._tokens is None:
                self._tokens = self._login(deadline)
            elif self._tokens.access_token == rejected_token:
                self._tokens = self._refresh(self._tokens, deadline)
            return self._tokens.access_token

    def login(self) -> None:
        with self._locked(NO_DEADLINE):
            self._tokens = self._login(NO_DEADLINE)

    @contextmanager
    def _locked(self, deadline: Deadline) -> Iterator[None]:
        remaining = deadline.remaining()
        if not self._lock.acquire(timeout=-1 if remaining is None else remaining):
            raise ApiUnavailable("auth_busy")
        try:
            yield
        finally:
            self._lock.release()

    def _login(self, deadline: Deadline) -> Tokens:
        return self._grant("password", {"email": self._email, "password": self._password}, deadline)

    def _refresh(self, tokens: Tokens, deadline: Deadline) -> Tokens:
        try:
            return self._grant("refresh_token", {"refresh_token": tokens.refresh_token}, deadline)
        except LoginRejected:
            return self._login(deadline)

    def _grant(self, grant_type: str, body: dict[str, str], deadline: Deadline) -> Tokens:
        response = send(
            self._http,
            "POST",
            self._token_url,
            deadline,
            params={"grant_type": grant_type},
            json=body,
            headers={"apikey": self._publishable_key},
        )
        data = json_body(response)
        if response.status_code in LOGIN_REJECTED_STATUSES:
            raise LoginRejected(_auth_error_code(data), f"http_{response.status_code}")
        if response.status_code != httpx.codes.OK or not isinstance(data, dict) or "access_token" not in data:
            raise ApiUnavailable(f"auth_http_{response.status_code}")
        return self._tokens_from(data)

    def _tokens_from(self, data: dict) -> Tokens:
        now = self._clock()
        lifetime = float(data.get("expires_in") or 0)
        expires_at = float(data.get("expires_at") or now + lifetime)
        margin = min(MAX_REFRESH_MARGIN_SECONDS, max(expires_at - now, 0) / 4)
        self._redactor.replace(SESSION_SLOT, data["access_token"], data.get("refresh_token"))
        return Tokens(
            access_token=data["access_token"],
            refresh_token=data.get("refresh_token", ""),
            expires_at=expires_at,
            refresh_at=expires_at - margin,
        )


def _auth_error_code(data: object) -> str:
    if isinstance(data, dict):
        return str(data.get("error_code") or data.get("error") or "login_rejected")
    return "login_rejected"
