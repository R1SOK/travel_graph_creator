from __future__ import annotations

from collections.abc import AsyncIterator
from uuid import UUID

from fastapi import FastAPI
from fastapi.testclient import TestClient

from contracts.stream import AssistantDeltaData, GraphUpdatedData
from contracts.travel import TravelStreamRequest
from presentations.dependencies import get_travel_stream_service
from presentations.routers.travel import router
from services.travel_stream import TravelStreamEvent


class StubService:
    async def stream(
        self,
        request: TravelStreamRequest,
        stream_id: UUID,
    ) -> AsyncIterator[TravelStreamEvent]:
        yield TravelStreamEvent(
            event="assistant.delta",
            data=AssistantDeltaData(stream_id=stream_id, delta="Готово"),
        )
        yield TravelStreamEvent(
            event="graph.updated",
            data=GraphUpdatedData(stream_id=stream_id, graph=request.current_graph),
        )


def test_existing_stream_endpoint_envelope_is_unchanged():
    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_travel_stream_service] = lambda: StubService()

    with TestClient(app) as client:
        response = client.post(
            "/v1/travel/stream",
            headers={"Accept": "text/event-stream"},
            json={
                "client_request_id": "request-1",
                "chat_history": [{"role": "user", "content": "Построй маршрут"}],
                "current_graph": {},
            },
        )

    assert response.status_code == 200
    assert "event: stream.started" in response.text
    assert "event: assistant.delta" in response.text
    assert "event: graph.updated" in response.text
    assert "event: stream.completed" in response.text


def test_hotel_pagination_reaches_provider_through_api(monkeypatch):
    from services.travel_planner import service
    from services.travel_planner.aviasales import TravelProviders
    from services.travel_planner.graph_projection import draft_graph_projector
    from settings.settings import settings
    from tests.factories import make_valid_draft

    class FakeTutu:
        async def enrich(self, graph, *, hotels=False, city_id=None, hotel_page=1):
            assert (hotels, city_id, hotel_page) == (True, 'city_phuket', 2)
            return graph

    monkeypatch.setattr(settings, 'TUTU_MCP_ENABLED', True)
    monkeypatch.setattr(service, 'travel_providers', TravelProviders(FakeTutu(), None))
    graph = draft_graph_projector.project(draft=make_valid_draft(), source_graph={}, stream_id=UUID('12345678-1234-5678-1234-567812345678'))
    app = FastAPI()
    app.include_router(router)
    with TestClient(app) as client:
        response = client.post('/v1/travel/enrich', json={'graph': graph, 'kind': 'hotels', 'city_id': 'city_phuket', 'hotel_page': 2})
    assert response.status_code == 200
