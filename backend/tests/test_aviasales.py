from __future__ import annotations

import httpx
import pytest

from infrastructure.aviasales.client import AviasalesMcpClient
from services.travel_planner.aviasales import TravelProviders


@pytest.mark.asyncio
async def test_mcp_initializes_and_parses_sse(monkeypatch):
    original = httpx.AsyncClient
    calls = []
    def handler(request):
        import json
        body = json.loads(request.content)
        calls.append((body["method"], request.headers.get("mcp-session-id")))
        if body["method"] == "initialize":
            return httpx.Response(200, json={"jsonrpc": "2.0", "id": 1, "result": {}}, headers={"Mcp-Session-Id": "session"})
        if body["method"] == "notifications/initialized":
            return httpx.Response(202)
        result = {"jsonrpc": "2.0", "id": 2, "result": {"content": [{"type": "text", "text": json.dumps({"status": "ok", "data": []})}]}}
        return httpx.Response(200, text="event: message\ndata: " + json.dumps(result) + "\n\n", headers={"Content-Type": "text/event-stream"})
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kwargs: original(transport=httpx.MockTransport(handler), **kwargs))
    result = await AviasalesMcpClient("http://aviasales/mcp", "secret", 3).search({"origin": "MOW"})
    assert result["status"] == "ok"
    assert calls == [("initialize", None), ("notifications/initialized", "session"), ("tools/call", "session")]


@pytest.mark.asyncio
async def test_cached_prices_are_separate_from_bookable_offers():
    class FakeTutu:
        async def enrich(self, graph, *, hotels=False):
            return graph
    class FakeAviasales:
        async def search(self, args):
            assert args["one_way"] is True
            assert args["adults"] == 2
            return {"status": "ok", "currency": "rub", "data": [{"price": 12000, "departure_at": "2026-12-20T10:00:00+03:00", "transfers": 1, "booking_link": "https://www.aviasales.ru/search/example"}]}
    graph = {"currency": "RUB", "tripContext": {"adults": 2}, "selections": {"transport": []},
             "stages": [{"id": "s1", "order": 1, "departureDate": "2026-12-20", "extensions": {"transportIntents": [{"mode": "avia"}]}}],
             "edges": [{"stageId": "s1", "mode": "avia", "sourceMeta": {"provider": "tutu-mcp", "resolvedFrom": {"iata": "MOW"}, "resolvedTo": {"iata": "BKK"}}, "options": []}], "meta": {"providers": []}}
    result = await TravelProviders(FakeTutu(), FakeAviasales()).enrich(graph)
    assert result["extensions"]["aviasalesPrices"]["s1"]["offers"][0]["price"] == 12000
    assert result["edges"][0]["options"] == []


@pytest.mark.asyncio
async def test_hotel_pagination_is_forwarded_to_tutu():
    class FakeTutu:
        async def enrich(self, graph, *, hotels=False, city_id=None, hotel_page=1):
            assert hotels is True
            assert city_id == 'city'
            assert hotel_page == 2
            return graph

    graph = {'nodes': []}
    assert await TravelProviders(FakeTutu(), None).enrich(graph, hotels=True, city_id='city', hotel_page=2) == graph
