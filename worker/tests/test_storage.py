import pytest

from intel_framework.storage import RAW_FILE_NAME, file_name_of, object_name, screenshot_file_name

PREFIX = "8d1f8c1e-0000-4000-8000-000000000001/5b2c0a7e-0000-4000-8000-000000000002"


def test_object_names_are_prefix_and_file_name():
    assert object_name(PREFIX, RAW_FILE_NAME) == f"{PREFIX}/pages.jsonl.gz"
    assert object_name(PREFIX, screenshot_file_name("home")) == f"{PREFIX}/home.jpg"
    assert screenshot_file_name("product_2-b") == "product_2-b.jpg"


@pytest.mark.parametrize("kind", ["", "../home", "home page", "home.jpg", "kezdőlap"])
def test_unsafe_screenshot_kinds_are_rejected(kind):
    with pytest.raises(ValueError, match="screenshot kind"):
        screenshot_file_name(kind)


@pytest.mark.parametrize("prefix", ["", "ws", "ws/job/extra", "/ws/job", "ws/job/", "../job", "ws/..", "ws /job"])
def test_object_prefix_must_be_workspace_and_job(prefix):
    with pytest.raises(ValueError, match="object prefix"):
        object_name(prefix, RAW_FILE_NAME)


def test_file_name_of_an_object_name():
    assert file_name_of(f"{PREFIX}/home.jpg") == "home.jpg"
    with pytest.raises(ValueError, match="object prefix"):
        file_name_of("../escape/home.jpg/x")
