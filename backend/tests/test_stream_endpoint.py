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
