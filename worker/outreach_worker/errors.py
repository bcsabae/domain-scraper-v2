from __future__ import annotations

LEASE_GONE_CODES = frozenset({"lease_lost", "job_not_running", "job_not_found"})
MISSING_RPC_CODE = "PGRST202"


class ApiError(Exception):
    def __init__(self, code: str, detail: str = "") -> None:
        super().__init__(f"{code}: {detail}" if detail else code)
        self.code = code
        self.detail = detail


class Rejected(ApiError):
    pass


class ContractViolation(ApiError):
    pass


class Forbidden(ApiError):
    pass


class LeaseLost(ApiError):
    pass


class NotFound(ApiError):
    pass


class Invalid(ApiError):
    pass


class LoginRejected(ApiError):
    pass


class ApiUnavailable(ApiError):
    pass
