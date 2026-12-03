from __future__ import annotations

from typing import Literal

import pytest
from pydantic import BaseModel, ValidationError, model_validator

from crawl_engine.validation import validation_summary


class Inner(BaseModel):
    mode: Literal["a", "b"]


class Sample(BaseModel):
    name: str
    inner: Inner
    secret: int

    @model_validator(mode="after")
    def _named(self) -> Sample:
        if self.name == "bad":
            raise ValueError("name is bad")
        return self


def summary_of(data: dict, names: dict[str, str] | None = None) -> str:
    with pytest.raises(ValidationError) as raised:
        Sample.model_validate(data)
    return validation_summary(raised.value, names)


def test_each_error_is_named_by_its_dotted_location():
    assert summary_of({"inner": {"mode": "c"}, "secret": 1}) == (
        "name: Field required; inner.mode: Input should be 'a' or 'b'"
    )


def test_the_first_location_part_can_be_renamed():
    assert summary_of({"name": "x", "inner": {"mode": "a"}}, {"secret": "SECRET_VALUE"}) == (
        "SECRET_VALUE: Field required"
    )


def test_model_level_errors_have_no_location():
    assert summary_of({"name": "bad", "inner": {"mode": "a"}, "secret": 1}) == "Value error, name is bad"


def test_inputs_are_never_repeated():
    assert "hunter2" not in summary_of({"name": "x", "inner": {"mode": "a"}, "secret": "hunter2"})
