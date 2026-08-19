from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


PlannerAction = Literal["create", "modify", "clarify", "explain"]


class PlannerTurn(BaseModel):
    """Validated application representation of one structured LLM turn."""

    model_config = ConfigDict(
        extra="forbid",
        populate_by_name=True,
    )

    action: PlannerAction
    assistant_message: str = Field(
        alias="assistantMessage",
        min_length=1,
        max_length=2_000,
    )
    draft: dict[str, Any]
    changed_entity_ids: list[str] = Field(
        alias="changedEntityIds",
        default_factory=list,
        max_length=200,
    )


class ValidationIssue(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: str
    path: str
    message: str
    repairable: bool = True

    def as_repair_message(self) -> str:
        return f"{self.path}: [{self.code}] {self.message}"
