from copy import deepcopy
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient

from presentations.routers.travel import router
from services.travel_planner import service
from services.travel_planner.aviasales import TravelProviders
from services.travel_planner.enrichment import TutuGraphEnricher
from services.travel_planner.graph_projection import draft_graph_projector
from settings.settings import settings
from tests.factories import make_transport_intent, make_valid_draft
from tests.test_tutu_enrichment import FakeTutuClient


def branched_draft():
    draft = make_valid_draft()
    draft["tripIntent"]["tripType"] = "multi_city"
    stop = draft["nodes"][1]
    draft["nodes"].extend([
        {**stop, "id": "junction", "name": "Москва"},
        {**stop, "id": "other", "name": "Казань"},
    ])
    base = draft["stages"][0]

    def leg(key, source, target, order):
        return {**base, "id": key, "fromCityNodeId": source, "toCityNodeId": target, "orderHint": order,
                "transportIntents": [make_transport_intent("intent_" + key, "bus")]}

    draft["stages"] = [
        leg("other_leg", "junction", "other", 0),
        leg("chosen_leg", "junction", "city_phuket", 0),
        leg("common", "city_samara", "junction", 0),
    ]
    draft["routeChoiceGroups"] = [{
        "id": "direction", "label": "Куда дальше", "orderHint": 0, "required": True,
        "options": [
            {"id": "other", "label": "Казань", "stageIds": ["common", "other_leg"], "notes": ""},
            {"id": "chosen", "label": "Пхукет", "stageIds": ["common", "chosen_leg"], "notes": ""},
        ],
    }]
    return draft


def test_route_choice_controls_api_transport_and_hotel_search(monkeypatch):
    calls = []

    class RecordingTutu(FakeTutuClient):
        async def call_tool(self, name, arguments):
            calls.append((name, arguments))
            return await super().call_tool(name, arguments)

    monkeypatch.setattr(settings, "TUTU_MCP_ENABLED", True)
    monkeypatch.setattr(service, "travel_providers", TravelProviders(TutuGraphEnricher(client=RecordingTutu()), None))
    draft = branched_draft()
    graph = draft_graph_projector.project(draft=draft, source_graph={}, stream_id=uuid4())
    app = FastAPI()
    app.include_router(router)

    with TestClient(app) as client:
        def search(kind="transport", city_id=None):
            return client.post("/v1/travel/enrich", json={"graph": graph, "kind": kind, "city_id": city_id})

        assert search().status_code == 409
        assert calls == []
        graph["selections"]["routes"] = [{"groupId": "direction", "optionId": "chosen"}]
        for stage_id, destination in [("common", "Москва"), ("chosen_leg", "Пхукет")]:
            result = search()
            assert result.status_code == 200, result.text
            graph = result.json()
            assert calls[-1][1]["destination"] == destination
            edge = next(edge for edge in graph["edges"] if edge["stageId"] == stage_id)
            graph["selections"]["transport"].append({"stageId": stage_id, "edgeId": edge["id"], "optionId": edge["options"][0]["id"]})

        assert {edge["stageId"] for edge in graph["edges"]} == {"common", "chosen_leg"}
        assert search("hotels", "other").status_code == 409
        assert search("hotels").status_code == 200
        assert all(args.get("city_name") != "Казань" for _, args in calls)
        assert any(args.get("city_name") == "Пхукет" for _, args in calls)

    refreshed = draft_graph_projector.project(draft=draft, source_graph=graph, stream_id=uuid4())
    assert refreshed["selections"]["routes"] == graph["selections"]["routes"]
    changed = deepcopy(draft)
    changed["routeChoiceGroups"][0]["options"][1]["stageIds"] = ["common", "other_leg"]
    refreshed = draft_graph_projector.project(draft=changed, source_graph=graph, stream_id=uuid4())
    assert refreshed["selections"].get("routes", []) == []
