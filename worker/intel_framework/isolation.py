from __future__ import annotations

import multiprocessing
import os
import signal
import threading
import time
from collections.abc import Callable
from typing import Any

_SPAWN = multiprocessing.get_context("spawn")
_REAP_SECONDS = 5
_PARENT_POLL_SECONDS = 0.5


class IsolationTimeout(Exception):
    pass


class IsolationFailure(Exception):
    pass


def run_isolated[T](target: Callable[..., T], args: tuple[Any, ...], deadline_seconds: float) -> T:
    receiver, sender = _SPAWN.Pipe(duplex=False)
    process = _SPAWN.Process(target=_child_main, args=(sender, target, args))
    process.start()
    sender.close()
    try:
        if not receiver.poll(deadline_seconds):
            _kill_group(process)
            raise IsolationTimeout(f"{target.__name__} exceeded {deadline_seconds:g}s")
        try:
            outcome, value = receiver.recv()
        except EOFError as exc:
            process.join(_REAP_SECONDS)
            raise IsolationFailure(f"{target.__name__} exited with code {process.exitcode}") from exc
    finally:
        receiver.close()
        _reap(process)
    if outcome == "error":
        raise IsolationFailure(value)
    return value


def _reap(process: multiprocessing.process.BaseProcess) -> None:
    process.join(_REAP_SECONDS)
    if process.is_alive():
        _kill_group(process)


def _kill_group(process: multiprocessing.process.BaseProcess) -> None:
    try:
        os.killpg(process.pid, signal.SIGKILL)
    except (ProcessLookupError, PermissionError):
        process.kill()
    process.join(_REAP_SECONDS)


def _child_main(sender: Any, target: Callable[..., Any], args: tuple[Any, ...]) -> None:
    os.setsid()
    _exit_with_parent(os.getppid())
    try:
        message = ("ok", target(*args))
    except Exception as exc:
        message = ("error", str(exc) or type(exc).__name__)
    sender.send(message)
    sender.close()


def _exit_with_parent(parent_pid: int) -> None:
    def watch() -> None:
        while os.getppid() == parent_pid:
            time.sleep(_PARENT_POLL_SECONDS)
        os.killpg(os.getpgrp(), signal.SIGKILL)

    threading.Thread(target=watch, name="parent-watch", daemon=True).start()
