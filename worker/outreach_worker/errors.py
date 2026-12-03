from __future__ import annotations

LEASE_GONE_CODES = frozenset({"lease_lost", "job_not_running", "job_not_found"})
FORBIDDEN_SQLSTATE = "42501"
NOT_FOUND_SQLSTATE = "P0002"
INVALID_SQLSTATE = "22023"
CONFLICT_SQLSTATE_CLASS = "55"


class ApiError(Exception):
    retry_job = True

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


class Refusal(ApiError):
    pass


class Invalid(Refusal):
    retry_job = False


class Conflict(Refusal):
    pass


class LoginRejected(ApiError):
    pass


class ApiUnavailable(ApiError):
    pass


def database_error(sqlstate: str, code: str, detail: str) -> ApiError | None:
    if code in LEASE_GONE_CODES:
        return LeaseLost(code, detail)
    if sqlstate == FORBIDDEN_SQLSTATE:
        return Forbidden(code, detail)
    if sqlstate == NOT_FOUND_SQLSTATE:
        return NotFound(code, detail)
    if sqlstate == INVALID_SQLSTATE:
        return Invalid(code, detail)
    if sqlstate.startswith(CONFLICT_SQLSTATE_CLASS):
        return Conflict(code, detail)
    return None
