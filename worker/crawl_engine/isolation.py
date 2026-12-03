from __future__ import annotations

import logging
import os
import signal
import subprocess
import sys
import time
from collections.abc import Callable, Mapping
from contextlib import suppress
from dataclasses import dataclass, field, replace
from multiprocessing.connection import Connection
from typing import Any

CHILD_MODULE = f"{__package__}.isolated_child"
CHILD_ENVIRONMENT_KEYS = (
    "PATH",
    "HOME",
    "TMPDIR",
    "LANG",
    "LC_ALL",
    "LC_CTYPE",
    "TZ",
    "PLAYWRIGHT_BROWSERS_PATH",
    "PYTHONDONTWRITEBYTECODE",
    "PYTHONUNBUFFERED",
)
LOG_FORMAT = "%(asctime)s %(levelname)s %(name)s %(message)s"
MESSAGE_FIELD = "%(message)s"
REAP_SECONDS = 5
WAIT_SLICE_SECONDS = 0.5
OK = "ok"
ERROR = "error"

Cancelled = Callable[[], bool]


class IsolationTimeout(Exception):
    pass


class IsolationFailure(Exception):
    pass


class IsolationCancelled(Exception):
    pass


def scrubbed_environment(source: Mapping[str, str] | None = None) -> dict[str, str]:
    environment = os.environ if source is None else source
    return {key: environment[key] for key in CHILD_ENVIRONMENT_KEYS if key in environment}


def _child_environment() -> dict[str, str]:
    return {**scrubbed_environment(), "PYTHONPATH": os.pathsep.join(path for path in sys.path if path)}


def _explicit_levels() -> dict[str, int]:
    return {
        name: logger.level
        for name, logger in logging.Logger.manager.loggerDict.items()
        if isinstance(logger, logging.Logger) and logger.level != logging.NOTSET
    }


@dataclass(frozen=True)
class ChildLogging:
    level: int
    format: str = LOG_FORMAT
    context: str | None = None
    levels: dict[str, int] = field(default_factory=dict)

    @classmethod
    def inherited(cls) -> ChildLogging:
        return _active_logging or cls(level=logging.getLogger().getEffectiveLevel(), levels=_explicit_levels())

    def with_context(self, context: str) -> ChildLogging:
        return replace(self, context=context)

    def line_format(self) -> str:
        if not self.context:
            return self.format
        tagged = f"[{self.context.replace('%', '%%')}] {MESSAGE_FIELD}"
        if MESSAGE_FIELD in self.format:
            return self.format.replace(MESSAGE_FIELD, tagged)
        return f"{self.format} {tagged}"

    def apply(self) -> None:
        global _active_logging
        logging.basicConfig(level=self.level, format=self.line_format(), force=True)
        for name, level in self.levels.items():
            logging.getLogger(name).setLevel(level)
        _active_logging = self


_active_logging: ChildLogging | None = None


def run_isolated[T](
    target: Callable[..., T],
    args: tuple[Any, ...],
    deadline_seconds: float,
    cancelled: Cancelled | None = None,
    child_logging: ChildLogging | None = None,
) -> T:
    to_child_read, to_child_write = os.pipe()
    from_child_read, from_child_write = os.pipe()
    sender = Connection(to_child_write, readable=False)
    receiver = Connection(from_child_read, writable=False)
    try:
        process = subprocess.Popen(
            [sys.executable, "-m", CHILD_MODULE, str(to_child_read), str(from_child_write)],
            env=_child_environment(),
            stdin=subprocess.DEVNULL,
            pass_fds=(to_child_read, from_child_write),
            start_new_session=True,
        )
    except BaseException:
        sender.close()
        receiver.close()
        raise
    finally:
        os.close(to_child_read)
        os.close(from_child_write)
    try:
        _send_work(sender, process, (child_logging or ChildLogging.inherited(), target, args), target)
        _await_result(receiver, process, target, deadline_seconds, cancelled)
        outcome, value = _receive(receiver, process, target)
    finally:
        sender.close()
        receiver.close()
        _reap(process)
    if outcome == ERROR:
        raise IsolationFailure(value)
    return value


def _exit_failure(process: subprocess.Popen[bytes], target: Callable[..., Any]) -> IsolationFailure:
    with suppress(subprocess.TimeoutExpired):
        process.wait(REAP_SECONDS)
    return IsolationFailure(f"{target.__name__} exited with code {process.returncode}")


def _send_work(sender: Connection, process: subprocess.Popen[bytes], work: Any, target: Callable[..., Any]) -> None:
    try:
        sender.send(work)
    except OSError as exc:
        raise _exit_failure(process, target) from exc
    sender.close()


def _await_result(
    receiver: Connection,
    process: subprocess.Popen[bytes],
    target: Callable[..., Any],
    deadline_seconds: float,
    cancelled: Cancelled | None,
) -> None:
    deadline = time.monotonic() + deadline_seconds
    while (remaining := deadline - time.monotonic()) > 0:
        if receiver.poll(min(WAIT_SLICE_SECONDS, remaining)):
            return
        if cancelled is not None and cancelled():
            _kill_group(process)
            raise IsolationCancelled(f"{target.__name__} cancelled")
    _kill_group(process)
    raise IsolationTimeout(f"{target.__name__} exceeded {deadline_seconds:g}s")


def _receive(receiver: Connection, process: subprocess.Popen[bytes], target: Callable[..., Any]) -> tuple[str, Any]:
    try:
        return receiver.recv()
    except EOFError as exc:
        raise _exit_failure(process, target) from exc


def _reap(process: subprocess.Popen[bytes]) -> None:
    try:
        process.wait(REAP_SECONDS)
    except subprocess.TimeoutExpired:
        _kill_group(process)


def _kill_group(process: subprocess.Popen[bytes]) -> None:
    try:
        os.killpg(process.pid, signal.SIGKILL)
    except (ProcessLookupError, PermissionError):
        process.kill()
    with suppress(subprocess.TimeoutExpired):
        process.wait(REAP_SECONDS)
