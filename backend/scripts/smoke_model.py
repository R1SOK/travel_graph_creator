from __future__ import annotations

import asyncio
from uuid import UUID

from contracts.travel import ChatMessage, TravelStreamRequest
from domain.travel_planner.semantic_validation import validate_travel_draft_semantics
from domain.travel_planner.models import PlannerTurn
from services.travel_planner.graph_projection import draft_graph_projector
from services.travel_planner.schema_validator import travel_schema_validator
from services.travel_planner.service import travel_planner_workflow


async def main() -> None:
    stream_id = UUID("12345678-1234-5678-1234-567812345678")
    request = TravelStreamRequest(
        client_request_id="gigachat-smoke",
        chat_history=[
            ChatMessage(
                role="user",
                content=(
                    "Хочу из Самары в Пхукет с 1 по 10 сентября 2026 года, "
                    "один взрослый"
                ),
            )
        ],
        current_graph={},
    )
    result = await travel_planner_workflow.invoke(
        {"request": request, "stream_id": str(stream_id)}
    )
    draft = result.get("final_draft")
    if draft is None:
        raise RuntimeError("Planner smoke test did not produce a valid draft")
    turn = PlannerTurn.model_validate(result["planner_result"])
    issues = travel_schema_validator.validate_turn(turn)
    semantic_issues = validate_travel_draft_semantics(draft)
    graph = draft_graph_projector.project(
        draft=draft,
        source_graph={},
        stream_id=stream_id,
    )
    graph_issues = travel_schema_validator.validate_graph(graph)
    print(
        {
            "action": turn.action,
            "accepted": result.get("accepted"),
            "repairAttempts": result.get("repair_attempts"),
            "schemaVersion": draft.get("schemaVersion"),
            "nodes": len(draft.get("nodes", [])),
            "stages": len(draft.get("stages", [])),
            "unresolved": len(draft.get("unresolved", [])),
            "schemaIssues": len(issues),
            "semanticIssues": len(semantic_issues),
            "graphIssues": len(graph_issues),
        }
    )


if __name__ == "__main__":
    asyncio.run(main())
