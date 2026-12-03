from __future__ import annotations

import itertools
import logging
import threading
import time
from pathlib import Path

import pytest

from outreach_worker.backoff import Backoff
from outreach_worker.errors import (
    ApiUnavailable,
    Conflict,
    ContractViolation,
    Forbidden,
    Invalid,
    LeaseLost,
    NotFound,
    Rejected,
)
from outreach_worker.failures import MAX_FAILURE_LENGTH
from outreach_worker.handlers import HandlerRegistry, JobCancelled, JobControl, JobFailure
from outreach_worker.loop import INVALID_CLAIMED_JOB, Worker
from outreach_worker.settings import SHUTDOWN_RELEASE_SECONDS
from tests.worker_fakes import FakeApi, RunningWorker, loop_config, make_job, wait_until


class ConcurrencyProbe:
    def __init__(self, hold_seconds: float) -> None:
        self.hold_seconds = hold_seconds
        self.current: dict[str, int] = {}
        self.peak: dict[str, int] = {}
        self._lock = threading.Lock()

    def __call__(self, job, control):
        with self._lock:
            self.current[job.kind] = self.current.get(job.kind, 0) + 1
            self.peak[job.kind] = max(self.peak.get(job.kind, 0), self.current[job.kind])
        time.sleep(self.hold_seconds)
        with self._lock:
            self.current[job.kind] -= 1
        return {"kind": job.kind}


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def make_worker(api, tmp_path: Path, handlers: dict, limits: dict | None = None, clock=None, **overrides) -> Worker:
    limits = limits or dict.fromkeys(handlers, 1)
    config = loop_config(tmp_path, limits, **overrides)
    if clock is None:
        return Worker(api, api, HandlerRegistry(handlers), config)
    return Worker(api, api, HandlerRegistry(handlers), config, clock)


def raising(error: Exception):
    def call(*args):
        raise error

    return call


def calls_for(api: FakeApi, name: str, job) -> list:
    return [call for call in api.named(name) if call.args[0] == job.id]


def holder_of(api: FakeApi, job) -> str:
    return calls_for(api, "renew_job", job)[0].args[1]


def test_each_kind_runs_at_most_its_limit_and_claims_only_free_slots(tmp_path):
    jobs = [make_job("crawl") for _ in range(5)] + [make_job("send") for _ in range(3)]
    api = FakeApi(jobs)
    probe = ConcurrencyProbe(hold_seconds=0.15)
    worker = make_worker(api, tmp_path, {"crawl": probe, "send": probe}, {"crawl": 2, "send": 1})
    with RunningWorker(worker):
        wait_until(lambda: len(api.named("complete_job")) == 8)
    assert probe.peak == {"crawl": 2, "send": 1}
    for call in api.named("claim_jobs"):
        kinds, n = call.args[0], call.args[1]
        assert len(kinds) == 1
        assert 1 <= n <= {"crawl": 2, "send": 1}[kinds[0]]


def test_every_claim_uses_its_own_holder_name_for_all_job_calls(tmp_path):
    first, second = make_job(), make_job()
    api = FakeApi([first, second])
    seen: dict = {}

    def handler(job, control):
        seen[job.id] = control.worker
        time.sleep(0.15)
        return {}

    with RunningWorker(make_worker(api, tmp_path, {"crawl": handler})):
        wait_until(lambda: len(api.named("complete_job")) == 2)
    holders = [call.args[2] for call in api.named("claim_jobs")]
    assert len(set(holders)) == len(holders)
    assert all(holder.startswith("test-worker:") for holder in holders)
    for job in (first, second):
        holder = calls_for(api, "complete_job", job)[0].args[1]
        assert holder in holders
        assert seen[job.id] == holder
        assert {call.args[1] for call in calls_for(api, "renew_job", job)} == {holder}
    assert seen[first.id] != seen[second.id]


def test_a_freed_slot_is_claimed_again_without_waiting_for_the_poll(tmp_path):
    api = FakeApi([make_job() for _ in range(3)])
    worker = make_worker(api, tmp_path, {"crawl": lambda job, control: {}}, poll_seconds=5)
    with RunningWorker(worker):
        wait_until(lambda: len(api.named("complete_job")) == 3, timeout=2)


def test_the_lease_is_renewed_for_the_whole_run_with_a_request_timeout(tmp_path):
    job = make_job()
    api = FakeApi([job])
    worker = make_worker(api, tmp_path, {"crawl": lambda job, control: time.sleep(0.4) or {"ok": True}})
    with RunningWorker(worker):
        wait_until(lambda: api.named("complete_job"))
        renewals_at_completion = len(calls_for(api, "renew_job", job))
        time.sleep(0.2)
    assert renewals_at_completion >= 3
    assert len(calls_for(api, "renew_job", job)) == renewals_at_completion
    assert all(call.args[2:] == (30, 0.025) for call in calls_for(api, "renew_job", job))


def test_a_lost_lease_cancels_the_handler_and_discards_its_result(tmp_path):
    job = make_job()
    api = FakeApi([job])
    api.renew_errors[job.id] = [LeaseLost("lease_lost")]
    seen_cancel = threading.Event()

    def handler(job, control):
        if control.cancelled.wait(2):
            seen_cancel.set()
        return {"late": True}

    worker = make_worker(api, tmp_path, {"crawl": handler})
    with RunningWorker(worker):
        wait_until(lambda: not worker.running()["crawl"] and seen_cancel.is_set())
    assert api.named("complete_job") == []
    assert api.named("fail_job") == []
    assert len(calls_for(api, "renew_job", job)) == 1


def test_a_lost_job_still_running_keeps_its_slot(tmp_path):
    lost, waiting = make_job(), make_job()
    api = FakeApi([lost])
    api.renew_errors[lost.id] = [LeaseLost("lease_lost")]
    release = threading.Event()

    def handler(job, control):
        release.wait(5)
        return {}

    worker = make_worker(api, tmp_path, {"crawl": handler})
    with RunningWorker(worker):
        wait_until(lambda: calls_for(api, "renew_job", lost))
        api.queue.append(waiting)
        time.sleep(0.2)
        assert worker.running() == {"crawl": 1}
        assert api.queue == [waiting]
        release.set()
        wait_until(lambda: not api.queue)


def test_the_lease_expires_locally_even_when_renewal_hangs(tmp_path):
    job = make_job()
    api = FakeApi([job])
    api.renew_delay = 2
    lost_at: list[float] = []

    def handler(job, control):
        started = time.monotonic()
        if control.cancelled.wait(3):
            lost_at.append(time.monotonic() - started)
        return {}

    worker = make_worker(api, tmp_path, {"crawl": handler}, lease_seconds=0.3, renew_interval=0.1)
    with RunningWorker(worker):
        wait_until(lambda: lost_at, timeout=3)
    assert lost_at[0] < 1.5
    assert api.named("complete_job") == []


def test_renewal_errors_until_the_deadline_lose_the_lease_and_show_in_health(tmp_path):
    job = make_job()
    api = FakeApi([job])
    api.renew_errors[job.id] = [ApiUnavailable("http_503") for _ in range(100)]
    cancelled = threading.Event()

    def handler(job, control):
        if control.cancelled.wait(3):
            cancelled.set()
        return {"late": True}

    worker = make_worker(api, tmp_path, {"crawl": handler}, lease_seconds=0.3)
    with RunningWorker(worker):
        wait_until(lambda: api.named("renew_job"))
        wait_until(lambda: worker.health()[1]["last_api_error"] == "http_503")
        wait_until(cancelled.is_set, timeout=3)
    assert api.named("complete_job") == []


def test_a_completed_job_does_not_report_a_lost_lease_later(tmp_path, caplog):
    api = FakeApi([make_job()])
    with RunningWorker(make_worker(api, tmp_path, {"crawl": lambda job, control: {}}, lease_seconds=0.2)):
        wait_until(lambda: api.named("complete_job"))
        time.sleep(0.4)
    assert " lost: " not in caplog.text


def outcome_lines(caplog, job) -> list[str]:
    prefix = f"job {job.id} ({job.kind}) "
    lines = [record.getMessage() for record in caplog.records if record.getMessage().startswith(prefix)]
    return [line for line in lines if not line.startswith(f"{prefix}claimed")]


def test_a_completed_job_logs_one_outcome_line(tmp_path, caplog):
    caplog.set_level(logging.INFO)
    job = make_job()
    api = FakeApi([job])
    with RunningWorker(make_worker(api, tmp_path, {"crawl": lambda job, control: {}})):
        wait_until(lambda: api.named("complete_job"))
    assert outcome_lines(caplog, job) == [f"job {job.id} (crawl) completed"]
    assert "finished" not in caplog.text


def test_a_failed_job_logs_its_masked_reason_and_retry_flag(tmp_path, caplog):
    caplog.set_level(logging.INFO)
    job = make_job("enrich")
    api = FakeApi([job])

    def handler(job, control):
        control.mask("key-123")
        raise JobFailure("provider refused key-123", retry=False)

    with RunningWorker(make_worker(api, tmp_path, {"enrich": handler})):
        wait_until(lambda: api.named("fail_job"))
    assert outcome_lines(caplog, job) == [f"job {job.id} (enrich) failed: provider refused *** (retry=False)"]


def test_a_lost_job_logs_one_lost_line(tmp_path, caplog):
    caplog.set_level(logging.INFO)
    job = make_job()
    api = FakeApi([job])
    api.renew_errors[job.id] = [LeaseLost("lease_lost")]
    worker = make_worker(api, tmp_path, {"crawl": lambda job, control: control.cancelled.wait(2) and {}})
    with RunningWorker(worker):
        wait_until(lambda: not worker.running()["crawl"] and api.named("renew_job"))
    assert outcome_lines(caplog, job) == [f"job {job.id} (crawl) lost: lease_lost"]


def test_a_released_job_logs_one_released_line(tmp_path, caplog):
    caplog.set_level(logging.INFO)
    job = make_job()
    api = FakeApi([job])
    stop = threading.Event()
    worker = make_worker(api, tmp_path, {"crawl": lambda job, control: stop.wait(5)}, shutdown_grace_seconds=0.1)
    running = RunningWorker(worker)
    with running:
        wait_until(lambda: worker.running()["crawl"] == 1)
    stop.set()
    assert outcome_lines(caplog, job) == [f"job {job.id} (crawl) released"]


@pytest.mark.parametrize("retry", [True, False])
def test_a_job_failure_is_reported_with_its_reason_and_retry_flag(tmp_path, retry):
    job = make_job()
    api = FakeApi([job])

    def handler(job, control):
        raise JobFailure("registry_result_empty", retry=retry)

    with RunningWorker(make_worker(api, tmp_path, {"crawl": handler})):
        wait_until(lambda: api.named("fail_job"))
    call = api.named("fail_job")[0]
    assert call.args[0] == job.id
    assert call.args[2:] == ("registry_result_empty", retry)
    assert api.named("complete_job") == []


def test_a_job_failure_reason_is_redacted_and_capped(tmp_path):
    api = FakeApi([make_job()])
    api.redactor.add("mailbox-token")

    def handler(job, control):
        raise JobFailure("gmail refused mailbox-token " + "y" * 1000, retry=False)

    with RunningWorker(make_worker(api, tmp_path, {"crawl": handler})):
        wait_until(lambda: api.named("fail_job"))
    reason = api.named("fail_job")[0].args[2]
    assert reason.startswith("gmail refused ***")
    assert len(reason) == MAX_FAILURE_LENGTH


def test_an_unexpected_error_fails_with_retry_and_a_short_redacted_message(tmp_path):
    api = FakeApi([make_job()])
    api.redactor.add("s3cret-token")

    def handler(job, control):
        raise ValueError("bad response for s3cret-token " + "x" * 1000)

    with RunningWorker(make_worker(api, tmp_path, {"crawl": handler})):
        wait_until(lambda: api.named("fail_job"))
    _, _, message, retry = api.named("fail_job")[0].args
    assert retry is True
    assert message.startswith("ValueError: bad response for ***")
    assert len(message) == MAX_FAILURE_LENGTH


def test_an_error_without_a_message_reports_its_type(tmp_path):
    api = FakeApi([make_job()])

    def handler(job, control):
        raise KeyError

    with RunningWorker(make_worker(api, tmp_path, {"crawl": handler})):
        wait_until(lambda: api.named("fail_job"))
    assert api.named("fail_job")[0].args[2] == "KeyError"


def test_lease_lost_while_completing_is_dropped(tmp_path):
    job = make_job()
    api = FakeApi([job])
    api.report_errors[job.id] = [LeaseLost("lease_lost")]
    with RunningWorker(make_worker(api, tmp_path, {"crawl": lambda job, control: {"n": 1}})):
        wait_until(lambda: api.named("complete_job"))
        time.sleep(0.1)
    assert len(api.named("complete_job")) == 1
    assert api.named("fail_job") == []


def test_a_transient_error_while_completing_is_retried(tmp_path):
    job = make_job()
    api = FakeApi([job])
    api.report_errors[job.id] = [ApiUnavailable("network_error"), ApiUnavailable("http_502")]
    with RunningWorker(make_worker(api, tmp_path, {"crawl": lambda job, control: {"n": 1}})):
        wait_until(lambda: len(api.named("complete_job")) == 3)
    assert api.named("fail_job") == []


def test_reporting_gives_up_after_one_lease_and_stops_renewing(tmp_path):
    job = make_job()
    api = FakeApi([job])
    api.report_errors[job.id] = [ApiUnavailable("http_503") for _ in range(1000)]
    worker = make_worker(api, tmp_path, {"crawl": lambda job, control: {}}, lease_seconds=0.4)
    with RunningWorker(worker):
        wait_until(lambda: api.named("complete_job"))
        wait_until(lambda: not worker.running()["crawl"], timeout=3)
        renewals = len(calls_for(api, "renew_job", job))
        attempts = len(api.named("complete_job"))
        time.sleep(0.3)
        assert len(calls_for(api, "renew_job", job)) == renewals
        assert len(api.named("complete_job")) == attempts
    assert attempts >= 3


def test_a_refused_result_fails_the_job_without_retry(tmp_path):
    job = make_job("enrich")
    api = FakeApi([job])
    api.report_errors[job.id] = [Invalid("field_not_writable", "industry")]
    with RunningWorker(make_worker(api, tmp_path, {"enrich": lambda job, control: {"values": {"industry": "x"}}})):
        wait_until(lambda: api.named("fail_job"))
    assert api.named("fail_job")[0].args[2:] == ("field_not_writable: industry", False)


@pytest.mark.parametrize(
    ("refusal", "reason"),
    [
        (Rejected("23505", "duplicate key"), "23505: duplicate key"),
        (Forbidden("forbidden"), "forbidden"),
        (NotFound("company_not_found"), "company_not_found"),
        (Conflict("send_in_progress"), "send_in_progress"),
    ],
)
def test_other_refusals_of_a_result_fail_the_job_with_retry(tmp_path, refusal, reason):
    job = make_job()
    api = FakeApi([job])
    api.report_errors[job.id] = [refusal]
    with RunningWorker(make_worker(api, tmp_path, {"crawl": lambda job, control: {}})):
        wait_until(lambda: api.named("fail_job"))
    assert api.named("fail_job")[0].args[2:] == (reason, True)


def test_a_blank_job_failure_reason_becomes_handler_failed(tmp_path):
    api = FakeApi([make_job()])

    def handler(job, control):
        raise JobFailure("  ", retry=False)

    with RunningWorker(make_worker(api, tmp_path, {"crawl": handler})):
        wait_until(lambda: api.named("fail_job"))
    assert api.named("fail_job")[0].args[2:] == ("handler_failed", False)


def test_each_job_gets_its_own_work_dir_that_is_removed_afterwards(tmp_path):
    job = make_job()
    api = FakeApi([job])
    seen: list[Path] = []

    def handler(job, control):
        (control.work_dir / "pages.jsonl.gz").write_bytes(b"data")
        seen.append(control.work_dir)
        return {}

    with RunningWorker(make_worker(api, tmp_path, {"crawl": handler})):
        wait_until(lambda: api.named("complete_job"))
    assert seen[0].parent == tmp_path
    assert seen[0].name.startswith(str(job.id))
    wait_until(lambda: not seen[0].exists())


def test_a_job_without_a_handler_is_failed_with_retry(tmp_path):
    job = make_job("send")
    api = FakeApi([job])
    worker = Worker(api, api, HandlerRegistry({}), loop_config(tmp_path, {"send": 1}))
    with RunningWorker(worker):
        wait_until(lambda: api.named("fail_job"))
    assert api.named("fail_job")[0].args[2:] == ("LookupError: no handler for job kind 'send'", True)


def test_a_job_whose_work_dir_cannot_be_made_is_failed_with_retry(tmp_path, monkeypatch):
    api = FakeApi([make_job()])

    def refuse(*args, **kwargs):
        raise OSError("disk full")

    monkeypatch.setattr("outreach_worker.runs.tempfile.mkdtemp", refuse)
    with RunningWorker(make_worker(api, tmp_path, {"crawl": lambda job, control: {}})):
        wait_until(lambda: api.named("fail_job"))
    assert api.named("fail_job")[0].args[2:] == ("OSError: disk full", True)


def test_shutdown_signals_stopping_then_cancels_and_releases_after_the_grace_period(tmp_path):
    stubborn, cooperative, quick = make_job("crawl"), make_job("send"), make_job("sync")
    api = FakeApi([stubborn, cooperative, quick])
    release = threading.Event()
    cancelled_during_grace: list[bool] = []

    def ignores_everything(job, control):
        release.wait(5)
        return {"late": True}

    def cancels(job, control):
        control.cancelled.wait(5)
        control.raise_if_cancelled()

    def finishes_on_stopping(job, control):
        control.stopping.wait(5)
        cancelled_during_grace.append(control.cancelled.is_set())
        return {"finished": True}

    handlers = {"crawl": ignores_everything, "send": cancels, "sync": finishes_on_stopping}
    worker = make_worker(api, tmp_path, handlers, shutdown_grace_seconds=0.3)
    running = RunningWorker(worker)
    running.__enter__()
    wait_until(lambda: sum(worker.running().values()) == 3)
    claims_before_stop = len(api.named("claim_jobs"))
    running.stop()
    release.set()
    time.sleep(0.1)
    assert cancelled_during_grace == [False]
    assert calls_for(api, "complete_job", quick)[0].args[2] == {"finished": True}
    assert calls_for(api, "release_job", stubborn)[0].args[1] == holder_of(api, stubborn)
    assert calls_for(api, "release_job", cooperative)
    assert api.named("fail_job") == []
    assert calls_for(api, "complete_job", stubborn) == []
    assert len(api.named("claim_jobs")) == claims_before_stop


def test_a_lost_lease_at_release_is_dropped(tmp_path):
    job = make_job()
    api = FakeApi([job])
    api.release_errors[job.id] = [LeaseLost("lease_lost")]
    release = threading.Event()
    worker = make_worker(api, tmp_path, {"crawl": lambda job, control: release.wait(5)}, shutdown_grace_seconds=0.1)
    running = RunningWorker(worker)
    running.__enter__()
    wait_until(lambda: worker.running()["crawl"] == 1)
    running.stop()
    release.set()
    assert len(api.named("release_job")) == 1
    assert api.named("fail_job") == []


def test_the_loop_always_releases_running_jobs_when_it_crashes(tmp_path, monkeypatch):
    job = make_job()
    api = FakeApi([job])
    release = threading.Event()
    worker = make_worker(
        api, tmp_path, {"crawl": lambda job, control: release.wait(5)}, {"crawl": 2}, shutdown_grace_seconds=0.1
    )
    crashed: list[BaseException] = []

    def run() -> None:
        try:
            worker.run()
        except RuntimeError as error:
            crashed.append(error)

    thread = threading.Thread(target=run, daemon=True)
    thread.start()
    wait_until(lambda: worker.running()["crawl"] == 1)

    def broken_claim(*args):
        raise RuntimeError("bug")

    monkeypatch.setattr(api, "claim_jobs", broken_claim)
    thread.join(5)
    release.set()
    assert crashed
    assert calls_for(api, "release_job", job)


def test_a_handler_that_cancels_itself_fails_with_retry(tmp_path):
    api = FakeApi([make_job()])

    def handler(job, control):
        raise JobCancelled()

    with RunningWorker(make_worker(api, tmp_path, {"crawl": handler})):
        wait_until(lambda: api.named("fail_job"))
    assert api.named("fail_job")[0].args[2:] == ("job_cancelled", True)


def test_uploads_are_refused_once_cancelled(tmp_path):
    api = FakeApi()
    control = JobControl(api, "holder", tmp_path)
    (tmp_path / "x").write_bytes(b"pages")
    control.upload("crawls", "ws/job/pages.jsonl.gz", tmp_path / "x", "application/gzip")
    control.cancelled.set()
    with pytest.raises(JobCancelled):
        control.upload("crawls", "ws/job/pages.jsonl.gz", tmp_path / "x", "application/gzip")
    assert len(api.named("upload")) == 1


def test_deletes_are_refused_once_cancelled(tmp_path):
    api = FakeApi()
    control = JobControl(api, "holder", tmp_path)
    api.objects["ws/job/pages.jsonl.gz"] = b"x"
    assert control.delete("crawls", ["ws/job/pages.jsonl.gz"]) == ["ws/job/pages.jsonl.gz"]
    control.cancelled.set()
    with pytest.raises(JobCancelled):
        control.delete("crawls", ["ws/job/pages.jsonl.gz"])
    assert len(api.named("delete")) == 1


def test_claim_errors_back_off_and_show_in_health(tmp_path):
    api = FakeApi()
    api.claim_errors["crawl"] = [ApiUnavailable("http_503") for _ in range(4)]
    worker = make_worker(api, tmp_path, {"crawl": lambda job, control: {}}, claim_backoff=Backoff(0.05, 0.4))
    with RunningWorker(worker):
        wait_until(lambda: len(api.named("claim_jobs")) >= 3)
        healthy, body = worker.health()
        assert not healthy
        assert body["last_api_error"] == "http_503"
        assert body["api_failures"] >= 2
        wait_until(lambda: worker.health()[0], timeout=3)
    times = [call.at for call in api.named("claim_jobs")]
    gaps = [later - earlier for earlier, later in itertools.pairwise(times)]
    assert gaps[3] > 2 * gaps[0]


def test_a_contract_violation_in_claims_backs_off_like_other_api_errors(tmp_path):
    api = FakeApi()
    api.claim_errors["crawl"] = [ContractViolation("invalid_claimed_jobs", "1 validation errors")]
    worker = make_worker(api, tmp_path, {"crawl": lambda job, control: {}})
    with RunningWorker(worker):
        wait_until(lambda: len(api.named("claim_jobs")) >= 2)
        wait_until(lambda: worker.health()[0])


def test_one_kinds_claim_failure_does_not_starve_the_others(tmp_path):
    send = make_job("send")
    api = FakeApi([send])
    api.claim_errors["crawl"] = [ApiUnavailable("http_503") for _ in range(1000)]
    worker = make_worker(api, tmp_path, {"crawl": lambda job, control: {}, "send": lambda job, control: {}})
    with RunningWorker(worker):
        wait_until(lambda: calls_for(api, "complete_job", send))
        assert worker.health()[1]["last_api_error"] == "http_503"


def test_backoff_doubles_up_to_its_cap():
    backoff = Backoff(1, 8)
    assert [backoff.delay(n) for n in range(6)] == [0, 1, 2, 4, 8, 8]
    assert backoff.delay(10_000) == 8


def test_health_needs_login_and_a_recent_successful_claim(tmp_path):
    api = FakeApi()
    clock = Clock()
    worker = make_worker(api, tmp_path, {"crawl": lambda job, control: {}}, {"crawl": 2}, clock, poll_seconds=5)
    assert worker.health()[0] is False
    with RunningWorker(worker):
        wait_until(lambda: api.named("claim_jobs"))
        wait_until(lambda: worker.health()[0])
        body = worker.health()[1]
        assert body["running"] == {"crawl": 0}
        assert body["limits"] == {"crawl": 2}
        assert body["last_poll_at"]
        clock.now += 3 * 5 + 1
        assert worker.health()[0] is False
        api.logged_in = False
        clock.now -= 3 * 5 + 1
        assert worker.health()[0] is False
    assert worker.health()[1]["stopping"] is True


def test_when_all_slots_are_busy_a_renewal_counts_as_contact(tmp_path, caplog):
    caplog.set_level(logging.INFO)
    api = FakeApi([make_job()])
    clock = Clock()
    release = threading.Event()
    worker = make_worker(
        api, tmp_path, {"crawl": lambda job, control: release.wait(5) and {}}, {"crawl": 1}, clock, poll_seconds=5
    )
    with RunningWorker(worker):
        wait_until(lambda: worker.running()["crawl"] == 1)
        renewals = len(api.named("renew_job"))
        clock.now += 3 * 5 + 1
        wait_until(lambda: len(api.named("renew_job")) > renewals)
        wait_until(lambda: worker.health()[0])
        release.set()


def test_shutdown_releases_all_stuck_jobs_in_parallel_with_a_bounded_timeout(tmp_path):
    jobs = [make_job() for _ in range(3)]
    api = FakeApi(jobs)
    api.release_delay = 0.4
    release = threading.Event()
    worker = make_worker(
        api, tmp_path, {"crawl": lambda job, control: release.wait(5)}, {"crawl": 3}, shutdown_grace_seconds=0.1
    )
    running = RunningWorker(worker)
    running.__enter__()
    wait_until(lambda: worker.running()["crawl"] == 3)
    started = time.monotonic()
    running.stop()
    elapsed = time.monotonic() - started
    release.set()
    assert len(api.named("release_job")) == 3
    assert all(call.args[2] == SHUTDOWN_RELEASE_SECONDS for call in api.named("release_job"))
    assert elapsed < 0.1 + 3 * 0.4


def test_a_run_still_reporting_at_shutdown_finishes_its_report(tmp_path):
    job = make_job()
    api = FakeApi([job])
    api.complete_delay = 0.4
    worker = make_worker(
        api, tmp_path, {"crawl": lambda job, control: control.stopping.wait(5) and {}}, shutdown_grace_seconds=0.1
    )
    running = RunningWorker(worker)
    running.__enter__()
    wait_until(lambda: worker.running()["crawl"] == 1)
    running.stop()
    assert calls_for(api, "complete_job", job)
    assert not worker.running()["crawl"]
    assert api.named("release_job") == []


def test_a_job_thread_that_cannot_start_is_failed_and_frees_its_slot(tmp_path, monkeypatch):
    job = make_job()
    api = FakeApi([job])
    real_start = threading.Thread.start

    def refuse_job_threads(thread):
        if thread.name.startswith("job-"):
            raise RuntimeError("can't start new thread")
        real_start(thread)

    monkeypatch.setattr(threading.Thread, "start", refuse_job_threads)
    worker = make_worker(api, tmp_path, {"crawl": lambda job, control: {}})
    with RunningWorker(worker):
        wait_until(lambda: api.named("fail_job"))
        assert worker.running() == {"crawl": 0}
        time.sleep(0.15)
    assert api.named("fail_job")[0].args[2:] == ("RuntimeError: can't start new thread", True)
    assert calls_for(api, "renew_job", job) == []
    assert list(tmp_path.iterdir()) == []


def test_claimed_rows_that_break_the_contract_are_failed_without_retry(tmp_path):
    valid, broken = make_job(), make_job()
    api = FakeApi([valid])
    api.invalid_claims = [broken.id]
    api.unreadable_claims = 1
    with RunningWorker(make_worker(api, tmp_path, {"crawl": lambda job, control: {}})):
        wait_until(lambda: calls_for(api, "complete_job", valid) and calls_for(api, "fail_job", broken))
    call = calls_for(api, "fail_job", broken)[0]
    assert call.args[1] == api.named("claim_jobs")[0].args[2]
    assert call.args[2:] == (INVALID_CLAIMED_JOB, False)


def test_handlers_cannot_call_lifecycle_rpcs(tmp_path):
    api = FakeApi()
    control = JobControl(api, "holder", tmp_path)
    for name in ("claim_jobs", "renew_job", "complete_job", "fail_job", "release_job"):
        with pytest.raises(JobFailure) as failure:
            control.rpc(name, {})
        assert (failure.value.reason, failure.value.retry) == (f"lifecycle_rpc_refused: {name}", False)
    control.rpc("save_crawl_run", {"p_job_id": "x"})
    assert [call.args[0] for call in api.named("rpc")] == ["save_crawl_run"]


@pytest.mark.parametrize(
    ("refusal", "reason"),
    [
        (Invalid("invalid_raw_path", "a/b"), "invalid_raw_path: a/b"),
        (Invalid("registry_result_empty"), "registry_result_empty"),
    ],
)
def test_a_22023_answer_to_a_handler_rpc_is_a_permanent_job_failure(tmp_path, refusal, reason):
    api = FakeApi()
    api.rpc = raising(refusal)
    control = JobControl(api, "holder", tmp_path)
    with pytest.raises(JobFailure) as failure:
        control.rpc("save_crawl_run", {})
    assert (failure.value.reason, failure.value.retry) == (reason, False)


def test_a_class_55_conflict_of_a_handler_rpc_is_retried(tmp_path):
    api = FakeApi()
    api.rpc = raising(Conflict("send_in_progress"))
    control = JobControl(api, "holder", tmp_path)
    with pytest.raises(JobFailure) as failure:
        control.rpc("save_messages", {})
    assert (failure.value.reason, failure.value.retry) == ("send_in_progress", True)


def test_save_sends_the_job_and_holder_with_the_arguments(tmp_path):
    api = FakeApi(rpc_results={"save_crawl_run": "run-1"})
    job = make_job()
    control = JobControl(api, "holder:7", tmp_path)
    assert control.save("save_crawl_run", job, p_values={"status": "done"}) == "run-1"
    assert api.args_of("rpc") == [
        ("save_crawl_run", {"p_job_id": str(job.id), "p_worker": "holder:7", "p_values": {"status": "done"}})
    ]


@pytest.mark.parametrize(("refusal", "retry"), [(Invalid("field_not_writable"), False), (Conflict("busy"), True)])
def test_save_maps_refusals_like_rpc(tmp_path, refusal, retry):
    api = FakeApi(rpc_results={"save_registry_result": refusal})
    control = JobControl(api, "holder", tmp_path)
    with pytest.raises(JobFailure) as failure:
        control.save("save_registry_result", make_job(), p_data={})
    assert (failure.value.reason, failure.value.retry) == (refusal.code, retry)


@pytest.mark.parametrize(
    "error", [LeaseLost("lease_lost"), ApiUnavailable("http_503"), Rejected("23505"), Forbidden("forbidden")]
)
def test_other_handler_rpc_errors_pass_through_unchanged(tmp_path, error):
    api = FakeApi()
    api.rpc = raising(error)
    control = JobControl(api, "holder", tmp_path)
    with pytest.raises(type(error)) as raised:
        control.rpc("save_messages", {})
    assert raised.value is error


def test_masked_values_are_hidden_in_job_errors(tmp_path):
    api = FakeApi([make_job()])

    def handler(job, control):
        control.mask("provider-key-1", None)
        raise RuntimeError("provider said no to provider-key-1 (provider-key-1 in url: provider%2Dkey-1)")

    with RunningWorker(make_worker(api, tmp_path, {"crawl": handler})):
        wait_until(lambda: api.named("fail_job"))
    assert "provider-key-1" not in api.named("fail_job")[0].args[2]
    assert api.named("mask")[0].args == ("provider-key-1", None)
