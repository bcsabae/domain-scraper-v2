import os
import time

import pytest

from intel_framework.isolation import IsolationFailure, IsolationTimeout, run_isolated
from tests import isolation_targets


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
