import logging
import os
import threading
import time

import pytest

from crawl_engine.isolation import (
    CHILD_ENVIRONMENT_KEYS,
    ChildLogging,
    IsolationCancelled,
    IsolationFailure,
    IsolationTimeout,
    run_isolated,
    scrubbed_environment,
)
from tests import isolation_targets

SECRET_VARIABLES = {
    "WORKER_PASSWORD": "hunter2-hunter2",
    "SUPABASE_PUBLISHABLE_KEY": "sb_publishable_x",
    "LLM_API_KEY": "sk-test",
    "ANTHROPIC_API_KEY": "sk-ant-test",
    "GOOGLE_CLIENT_SECRET": "client-secret",
    "SERPAPI_KEY": "serp",
}
ADDED_BY_MACOS = {"__CF_USER_TEXT_ENCODING"}


def wait_until_gone(pid: int, seconds: float) -> bool:
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            return True
        time.sleep(0.1)
    return False


def test_returns_the_target_result():
    assert run_isolated(isolation_targets.add, (2, 3), 30) == 5


def test_runs_in_its_own_session():
    child_session = run_isolated(isolation_targets.session_id, (), 30)
    assert child_session != os.getsid(0)


def test_target_exception_becomes_failure():
    with pytest.raises(IsolationFailure, match="kaboom"):
        run_isolated(isolation_targets.explode, (), 30)


def test_hard_exit_becomes_failure():
    with pytest.raises(IsolationFailure, match="exited with code 7"):
        run_isolated(isolation_targets.hard_exit, (7,), 30)


def test_deadline_kills_the_child():
    started = time.monotonic()
    with pytest.raises(IsolationTimeout):
        run_isolated(isolation_targets.sleep_forever, (), 1)
    assert time.monotonic() - started < 10


def test_killing_a_parent_also_ends_its_isolated_children(tmp_path):
    pid_file = tmp_path / "grandchild.pid"
    with pytest.raises(IsolationTimeout):
        run_isolated(isolation_targets.spawn_sleeping_grandchild, (str(pid_file),), 3)
    grandchild = int(pid_file.read_text())
    assert wait_until_gone(grandchild, 10)


def test_scrubbing_keeps_only_the_named_variables():
    source = {**SECRET_VARIABLES, "PATH": "/bin", "HOME": "/home/pwuser", "PLAYWRIGHT_BROWSERS_PATH": "/ms"}
    assert scrubbed_environment(source) == {"PATH": "/bin", "HOME": "/home/pwuser", "PLAYWRIGHT_BROWSERS_PATH": "/ms"}


@pytest.mark.parametrize("target", [isolation_targets.environment, isolation_targets.nested_environment])
def test_a_child_sees_no_secret_from_the_worker_environment(monkeypatch, target):
    for name, value in SECRET_VARIABLES.items():
        monkeypatch.setenv(name, value)
    seen = run_isolated(target, (), 60)
    assert not set(seen) & set(SECRET_VARIABLES)
    assert not [name for name in seen if name.endswith(("_KEY", "_SECRET", "_PASSWORD", "_TOKEN"))]
    assert set(seen) - ADDED_BY_MACOS <= {*CHILD_ENVIRONMENT_KEYS, "PYTHONPATH"}
    assert seen["PATH"] == os.environ["PATH"]


def test_a_set_cancel_kills_the_child_within_a_wait_slice(tmp_path):
    pid_file = tmp_path / "child.pid"
    cancel = threading.Event()
    threading.Timer(1, cancel.set).start()
    started = time.monotonic()
    with pytest.raises(IsolationCancelled):
        run_isolated(isolation_targets.write_pid_and_sleep, (str(pid_file),), 600, cancelled=cancel.is_set)
    assert time.monotonic() - started < 3
    assert wait_until_gone(int(pid_file.read_text()), 5)


def test_a_cancel_never_set_lets_the_target_finish():
    assert run_isolated(isolation_targets.add, (1, 1), 30, cancelled=lambda: False) == 2


def test_child_log_lines_keep_level_logger_and_the_job_context(capfd):
    logging_setup = ChildLogging(level=logging.INFO, context="workspace-1/job-1")
    run_isolated(isolation_targets.log_info, ("crawl_engine.crawler", "fetched page"), 30, child_logging=logging_setup)
    line = capfd.readouterr().err.strip()
    assert line.endswith("INFO crawl_engine.crawler [workspace-1/job-1] fetched page")
    assert time.strftime("%Y-%m-%d") in line


def test_nested_children_inherit_the_logging_setup(capfd):
    logging_setup = ChildLogging(level=logging.INFO, context="job-7", levels={"noisy": logging.WARNING})
    run_isolated(isolation_targets.nested_log_info, ("noisy", "hidden"), 60, child_logging=logging_setup)
    run_isolated(isolation_targets.nested_log_info, ("quiet", "shown"), 60, child_logging=logging_setup)
    lines = capfd.readouterr().err.strip().splitlines()
    assert len(lines) == 1
    assert lines[0].endswith("INFO quiet [job-7] shown")


def test_inherited_logging_copies_the_parent_levels(monkeypatch):
    monkeypatch.setattr(logging.getLogger(), "level", logging.DEBUG)
    monkeypatch.setattr(logging.getLogger("httpx"), "level", logging.WARNING)
    inherited = ChildLogging.inherited()
    assert inherited.level == logging.DEBUG
    assert inherited.levels["httpx"] == logging.WARNING
    assert inherited.context is None
