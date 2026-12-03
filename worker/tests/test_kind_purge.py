from __future__ import annotations

import pytest

from outreach_worker.handlers import JobCancelled, JobFailure
from outreach_worker.kinds.purge import purge
from tests.kind_fakes import HandlerApi, handler_control
from tests.worker_fakes import make_job

LISTED = ["ws/job-1/pages.jsonl.gz", "ws/job-1/home.jpg"]


def purge_job(objects):
    return make_job("purge", payload={"objects": objects})


def test_the_listed_objects_are_deleted_from_the_crawls_bucket(tmp_path):
    api = HandlerApi(objects=dict.fromkeys([*LISTED, "ws/job-2/pages.jsonl.gz"], b"x"))
    assert purge(purge_job(LISTED), handler_control(api, tmp_path)) == {"deleted": 2}
    assert api.named("delete") == [("delete", "crawls", LISTED)]
    assert list(api.objects) == ["ws/job-2/pages.jsonl.gz"]


def test_missing_objects_count_as_done(tmp_path):
    api = HandlerApi(objects={LISTED[0]: b"x"})
    assert purge(purge_job(LISTED), handler_control(api, tmp_path)) == {"deleted": 1}


def test_an_empty_list_deletes_nothing(tmp_path):
    api = HandlerApi()
    assert purge(purge_job([]), handler_control(api, tmp_path)) == {"deleted": 0}
    assert api.named("delete") == []


@pytest.mark.parametrize("objects", [None, "ws/job/pages.jsonl.gz", [""], [3]])
def test_an_invalid_object_list_fails_without_retry(tmp_path, objects):
    with pytest.raises(JobFailure, match="invalid_purge_objects") as failure:
        purge(purge_job(objects), handler_control(HandlerApi(), tmp_path))
    assert failure.value.retry is False


def test_deletes_are_refused_once_the_job_is_cancelled(tmp_path):
    api = HandlerApi(objects=dict.fromkeys(LISTED, b"x"))
    control = handler_control(api, tmp_path)
    control.cancelled.set()
    with pytest.raises(JobCancelled):
        purge(purge_job(LISTED), control)
    assert api.named("delete") == []
