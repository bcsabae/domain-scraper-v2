import logging
import os
import time
from pathlib import Path

from crawl_engine import single_extract
from crawl_engine.isolation import run_isolated


def add(a: int, b: int) -> int:
    return a + b


def session_id() -> int:
    return os.getsid(0)


def explode() -> None:
    raise RuntimeError("kaboom")


def hard_exit(code: int) -> None:
    os._exit(code)


def sleep_then_return(seconds: float, value: str) -> str:
    time.sleep(seconds)
    return value


def sleep_forever() -> None:
    while True:
        time.sleep(1)


def write_pid_and_sleep(pid_file: str) -> None:
    Path(pid_file).write_text(str(os.getpid()))
    sleep_forever()


def spawn_sleeping_grandchild(pid_file: str) -> None:
    run_isolated(write_pid_and_sleep, (pid_file,), 600)


def crashing_check(crawl, config) -> None:
    os._exit(3)


CRASHING_CHECK = single_extract("hu.phones", crashing_check)


def environment() -> dict[str, str]:
    return dict(os.environ)


def log_info(logger_name: str, message: str) -> None:
    logging.getLogger(logger_name).info(message)


def nested_log_info(logger_name: str, message: str) -> None:
    run_isolated(log_info, (logger_name, message), 30)


def nested_environment() -> dict[str, str]:
    return run_isolated(environment, (), 30)
