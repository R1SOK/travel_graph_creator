from __future__ import annotations

from copy import deepcopy
from uuid import UUID

import pytest

from contracts.travel import ChatMessage, TravelStreamRequest
from domain.travel_planner.models import PlannerTurn
from services.travel_planner.schema_validator import TravelSchemaValidator
from services.travel_planner.service import LangGraphTravelStreamService
from services.travel_planner.workflow import TravelPlannerWorkflow
from tests.factories import make_llm_draft, make_valid_draft


class RepairingFakeClient:
    def __init__(self) -> None:
        self.repair_calls = 0

    async def generate_plan(self, **kwargs):
        draft = make_llm_draft()
        draft["stages"][0]["toCityNodeId"] = "city_missing"
        return make_turn(draft)

    async def repair_plan(self, **kwargs):
        self.repair_calls += 1
        return make_turn(make_llm_draft())


class AlwaysInvalidFakeClient(RepairingFakeClient):
    async def repair_plan(self, **kwargs):
        self.repair_calls += 1
        draft = make_llm_draft()
        draft["stages"][0]["toCityNodeId"] = "city_missing"
        return make_turn(draft)


class InvalidEnricher:
    async def enrich(self, graph):
        enriched = deepcopy(graph)
        enriched["unexpectedProviderField"] = True
        return enriched


def make_turn(draft):
    return PlannerTurn.model_validate(
        {
            "action": "create",
            "assistantMessage": "Маршрут обновлён",
            "draft": draft,
            "changedEntityIds": ["city_samara", "city_phuket"],
        }
    )


def make_request(current_graph=None):
    return TravelStreamRequest(
        client_request_id="request-1",
        chat_history=[
            ChatMessage(
                role="user",
                content="Хочу из Самары на Пхукет в сентябре",
            )
        ],
        current_graph=current_graph or {},
    )


@pytest.mark.asyncio
async def test_workflow_repairs_one_invalid_result():
    client = RepairingFakeClient()
    workflow = TravelPlannerWorkflow(
        client=client,
        schema_validator=TravelSchemaValidator(),
    )

    result = await workflow.invoke(
        {"request": make_request(), "stream_id": "stream-1"}
    )

    assert result["accepted"] is True
    assert result["repair_attempts"] == 1
    assert client.repair_calls == 1


@pytest.mark.asyncio
async def test_workflow_falls_back_after_failed_repair():
    current_draft = make_valid_draft()
    current_graph = {"extensions": {"planningDraft": deepcopy(current_draft)}}
    client = AlwaysInvalidFakeClient()
    workflow = TravelPlannerWorkflow(
        client=client,
        schema_validator=TravelSchemaValidator(),
    )

    result = await workflow.invoke(
        {"request": make_request(current_graph), "stream_id": "stream-1"}
    )

    assert result["accepted"] is False
    assert result["final_draft"] == current_draft
    assert client.repair_calls == 2


@pytest.mark.asyncio
async def test_real_service_emits_existing_sse_service_contract():
    workflow = TravelPlannerWorkflow(
        client=RepairingFakeClient(),
        schema_validator=TravelSchemaValidator(),
    )
    service = LangGraphTravelStreamService(workflow=workflow)

    events = [
        event
        async for event in service.stream(
            make_request(),
            UUID("12345678-1234-5678-1234-567812345678"),
        )
    ]
    names = [event.event for event in events]

    assert names[0] == "status"
    assert "assistant.delta" in names
    assert names[-1] == "graph.updated"
    graph_event = events[-1].data
    assert graph_event.graph["schemaVersion"] == "1.0.0"


@pytest.mark.asyncio
async def test_service_preserves_base_graph_when_enrichment_is_invalid():
    workflow = TravelPlannerWorkflow(
        client=RepairingFakeClient(),
        schema_validator=TravelSchemaValidator(),
    )
    service = LangGraphTravelStreamService(
        workflow=workflow,
        enricher=InvalidEnricher(),
    )

    events = [
        event
        async for event in service.stream(
            make_request(),
            UUID("12345678-1234-5678-1234-567812345678"),
        )
    ]

    graph = events[-1].data.graph
    assert graph["schemaVersion"] == "1.0.0"
    assert graph["nodes"]
    assert "unexpectedProviderField" not in graph
    assert graph["meta"]["warnings"][-1]["code"] == "tutu_enrichment_invalid"
