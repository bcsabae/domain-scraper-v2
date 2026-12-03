from __future__ import annotations

import os
import signal
import sys
import threading
import time
from multiprocessing.connection import Connection
from typing import Any

from .isolation import ERROR, OK

PARENT_POLL_SECONDS = 0.5


def exit_with_parent(parent_pid: int) -> None:
    def watch() -> None:
        while os.getppid() == parent_pid:
            time.sleep(PARENT_POLL_SECONDS)
        os.killpg(os.getpgrp(), signal.SIGKILL)

    threading.Thread(target=watch, name="parent-watch", daemon=True).start()


def run_work(receiver: Connection) -> tuple[str, Any]:
    try:
        child_logging, target, args = receiver.recv()
        child_logging.apply()
        return OK, target(*args)
    except Exception as exc:
        return ERROR, str(exc) or type(exc).__name__


def main(receive_fd: int, send_fd: int) -> None:
    exit_with_parent(os.getppid())
    with Connection(receive_fd, writable=False) as receiver, Connection(send_fd, readable=False) as sender:
        sender.send(run_work(receiver))


if __name__ == "__main__":
    main(int(sys.argv[1]), int(sys.argv[2]))
