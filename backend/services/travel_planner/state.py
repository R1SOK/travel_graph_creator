from __future__ import annotations

from typing import Any, TypedDict

from contracts.travel import ChatMessage, TravelStreamRequest


class PlannerState(TypedDict, total=False):
    request: TravelStreamRequest
    stream_id: str
    client_request_id: str | None
    user_message: str
    history: list[ChatMessage]
    source_graph: dict[str, Any]
    current_draft: dict[str, Any] | None
    planner_result: dict[str, Any] | None
    validation_errors: list[dict[str, Any]]
    repair_attempts: int
    final_draft: dict[str, Any] | None
    assistant_message: str
    changed_entity_ids: list[str]
    accepted: bool
