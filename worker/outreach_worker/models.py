from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True)


class Job(ContractModel):
    id: UUID
    kind: str
    payload: dict[str, Any] = Field(default_factory=dict)
    attempts: int
    max_attempts: int
    company_id: UUID | None = None
    locked_until: datetime
    context: dict[str, Any] = Field(default_factory=dict)


class DeletedObject(ContractModel):
    name: str
