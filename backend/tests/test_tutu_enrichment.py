from __future__ import annotations

from uuid import UUID

import pytest

from services.travel_planner.enrichment import TutuGraphEnricher
from services.travel_planner.graph_projection import draft_graph_projector
from services.travel_planner.schema_validator import TravelSchemaValidator
from tests.factories import make_valid_draft, make_transport_intent


class FakeTutuClient:
    async def call_tool(self, name, arguments):
        if name == "search_bus":
            return {
                "offers": [{
                    "offer_id": "bus-offer-1",
                    "price": {"amount": 2100, "currency": "RUB"},
                    "duration_min": 300,
                    "carriers": ["Перевозчик"],
                    "departure_at": "2026-09-01T07:00:00+04:00",
                    "arrival_at": "2026-09-01T11:00:00+03:00",
                    "search_results_url": "https://bus.tutu.ru/search?route[0]=test",
                    "checkout_url": "https://mtp-deeplink.tutu.ru/bus?route[0]=test",
                    "legs": [{
                        "segments": [{
                            "from": "Автовокзал Самара",
                            "to": "Автовокзал Пхукет",
                            "departure_at": "2026-09-01T07:00:00+04:00",
                            "arrival_at": "2026-09-01T11:00:00+03:00",
                            "duration_min": 300,
                            "carrier": "Перевозчик",
                        }]
                    }],
                    "checkout_ref": {"transport": "bus"},
                    "details_ref": {"transport": "bus"},
                }],
                "meta": {"total_matched": 1, "has_more": False},
            }
        if name == "search_hotels":
            return {
                "hotels": [{
                    "hotel_id": "hotel-1",
                    "hotel_geo_id": "hotel-1",
                    "tutu_offer_id": "listing-1",
                    "name": "Отель у моря",
                    "stars": 4,
                    "address": "Центр",
                    "photos": ["https://cdn.tutu.ru/hotel.jpg"],
                    "review_summary": {
                        "rating": 8.7,
                        "scale": 10,
                        "review_count": 42,
                    },
                    "checkout_url": "https://hotel.tutu.ru/hotel",
                    "best_offer": {
                        "room_name": "Стандарт",
                        "price": {"amount": 12000, "currency": "RUB"},
                        "checkout_url": "https://hotel.tutu.ru/hotel",
                        "highlights": [],
                    },
                    "checkout_ref": {"transport": "hotels"},
                }],
                "stay": {
                    "check_in": "2026-09-02",
                    "check_out": "2026-09-10",
                    "nights": 8,
                },
            }
        return {"offers": [], "meta": {}}


@pytest.mark.asyncio
async def test_explicit_hotel_search_targets_city_even_without_intent_or_confirmed_transport():
    class RecordingClient(FakeTutuClient):
        def __init__(self):
            self.calls = []

        async def call_tool(self, name, arguments):
            self.calls.append((name, arguments))
            return await super().call_tool(name, arguments)

    draft = make_valid_draft()
    graph = draft_graph_projector.project(draft=draft, source_graph={}, stream_id=UUID("12345678-1234-5678-1234-567812345678"))
    city = next(node for node in graph["nodes"] if node.get("type") == "city" and (node.get("visit") or {}).get("nights"))
    city.setdefault("extensions", {})["hotelSearchIntent"] = {"enabled": False}
    client = RecordingClient()
    result = await TutuGraphEnricher(client=client).enrich(graph, hotels=True, city_id=city["id"])
    assert len(client.calls) == 1
    assert client.calls[0][0] == "search_hotels"
    assert client.calls[0][1]["city_name"] == city["name"]
    assert any(node.get("parentCityId") == city["id"] for node in result["nodes"] if node.get("type") == "hotel")
    assert TravelSchemaValidator().validate_graph(result) == []


@pytest.mark.asyncio
async def test_enrichment_adds_real_provider_offers_and_hotels():
    draft = make_valid_draft()
    draft["stages"][0]["transportIntents"] = [
        make_transport_intent("intent-bus", mode="bus")
    ]
    draft["stages"][1]["transportIntents"] = [make_transport_intent("return-bus", mode="bus")]
    graph = draft_graph_projector.project(
        draft=draft,
        source_graph={},
        stream_id=UUID("12345678-1234-5678-1234-567812345678"),
    )

    enricher = TutuGraphEnricher(client=FakeTutuClient())
    enriched = await enricher.enrich(graph)

    assert enriched["meta"]["providers"] == ["tutu-mcp"]
    assert enriched["edges"][0]["options"][0]["price"]["amount"] == 2100
    assert enriched["edges"][0]["options"][0]["booking"]["primaryUrl"].startswith("https://")
    assert not [node for node in enriched["nodes"] if node["type"] == "hotel"]
    assert len(enriched["edges"]) == 1
    first = enriched["edges"][0]
    enriched["selections"]["transport"].append({"stageId": first["stageId"], "edgeId": first["id"], "optionId": first["options"][0]["id"]})
    enriched = await enricher.enrich(enriched)
    assert len(enriched["edges"]) == 2
    second = enriched["edges"][1]
    enriched["selections"]["transport"].append({"stageId": second["stageId"], "edgeId": second["id"], "optionId": second["options"][0]["id"]})
    enriched = await enricher.enrich(enriched, hotels=True)
    hotels = [node for node in enriched["nodes"] if node["type"] == "hotel"]
    assert hotels[0]["summary"]["bestOffer"]["price"]["basis"] == "stay_total"
    assert hotels[0]["photos"] == ["https://cdn.tutu.ru/hotel.jpg"]
    assert TravelSchemaValidator().validate_graph(enriched) == []


def test_connecting_offer_keeps_every_airport_and_flight():
    from services.travel_planner.enrichment import _transport_option
    offer = {
        "offer_id": "connecting", "departure_at": "2026-12-01T10:00:00+03:00",
        "arrival_at": "2026-12-01T20:00:00-05:00", "duration_min": 1080,
        "is_multi_pnr": True, "multi_pnr_note": "Отдельные билеты",
        "legs": [{"segments": [
            {"from": "Москва — Внуково (VKO)", "to": "Стамбул — Новый (IST)",
             "departure_at": "2026-12-01T10:00:00+03:00", "arrival_at": "2026-12-01T14:00:00+03:00", "voyage_no": "TK-1"},
            {"from": "Стамбул — Новый (IST)", "to": "Нью-Йорк — Кеннеди (JFK)",
             "departure_at": "2026-12-01T16:00:00+03:00", "arrival_at": "2026-12-01T20:00:00-05:00", "voyage_no": "TK-2"},
        ]}],
    }
    option = _transport_option(offer, 1)
    assert len(option["segments"]) == 2
    assert option["segments"][0]["to"]["label"] == "Стамбул — Новый (IST)"
    assert option["segments"][1]["number"] == "TK-2"
    assert option["extensions"]["segmentDetailsAvailable"] is True
    assert option["extensions"]["selfTransfer"] is True
    assert option["durationMin"] == 1080


def test_connecting_flight_duration_includes_layover_and_timezones():
    from services.travel_planner.enrichment import _transport_option
    option = _transport_option({
        "departure_at": "2026-12-20T21:00:00+03:00",
        "arrival_at": "2026-12-22T11:40:00+07:00",
        "duration_min": 810,
    }, 1)
    assert option["durationMin"] == 2080


@pytest.mark.asyncio
async def test_refresh_does_not_duplicate_hotels():
    draft = make_valid_draft()
    for stage in draft["stages"]:
        stage["transportIntents"] = [make_transport_intent("bus-" + stage["id"], mode="bus")]
    graph = draft_graph_projector.project(
        draft=draft, source_graph={},
        stream_id=UUID("12345678-1234-5678-1234-567812345678"),
    )
    enricher = TutuGraphEnricher(client=FakeTutuClient())
    for _ in range(2):
        graph = await enricher.enrich(graph)
        edge = graph["edges"][-1]
        graph["selections"]["transport"].append({"stageId": edge["stageId"], "edgeId": edge["id"], "optionId": edge["options"][0]["id"]})
    first = await enricher.enrich(graph, hotels=True)
    second = await enricher.enrich(first, hotels=True)
    hotel_ids = [node["id"] for node in second["nodes"] if node["type"] == "hotel"]
    assert hotel_ids and len(hotel_ids) == len(set(hotel_ids))


def test_missing_segments_do_not_claim_a_direct_flight():
    from services.travel_planner.enrichment import _transport_option
    option = _transport_option({
        "departure_at": "2026-12-01T10:00:00+03:00",
        "arrival_at": "2026-12-01T20:00:00-05:00",
    }, 1)
    assert option["extensions"]["segmentDetailsAvailable"] is False


def test_incomplete_segments_do_not_turn_a_connection_into_nonstop():
    from services.travel_planner.enrichment import _transport_option
    option = _transport_option({
        "departure_at": "2026-12-01T10:00:00+03:00",
        "arrival_at": "2026-12-01T20:00:00-05:00",
        "legs": [{"segments": [
            {"from": "Москва (VKO)", "to": "Стамбул (IST)",
             "departure_at": "2026-12-01T10:00:00+03:00", "arrival_at": "2026-12-01T14:00:00+03:00"},
            {"from": "Стамбул (IST)", "to": "Нью-Йорк (JFK)"},
        ]}],
    }, 1)
    assert option["extensions"]["segmentDetailsAvailable"] is False


def _bus_graph_for_decisions():
    draft = make_valid_draft()
    draft["stages"][0]["transportIntents"] = [make_transport_intent("intent-bus", mode="bus")]
    draft["stages"][1]["transportIntents"][0]["enabled"] = False
    for city in draft["nodes"]:
        city["hotelSearchIntent"]["enabled"] = False
    return draft_graph_projector.project(draft=draft, source_graph={}, stream_id=UUID("12345678-1234-5678-1234-567812345678"))


@pytest.mark.asyncio
async def test_confirmed_ticket_survives_enrichment_without_being_researched():
    graph = await TutuGraphEnricher(client=FakeTutuClient()).enrich(_bus_graph_for_decisions())
    edge = graph["edges"][0]
    graph["selections"]["transport"] = [{"stageId": edge["stageId"], "edgeId": edge["id"], "optionId": edge["options"][0]["id"]}]

    class NoSearchClient:
        async def call_tool(self, name, arguments):
            raise AssertionError("Confirmed transport must not be searched again")

    enriched = await TutuGraphEnricher(client=NoSearchClient()).enrich(graph)
    assert enriched["edges"] == graph["edges"]
    assert enriched["selections"] == graph["selections"]
    assert not enriched["meta"]["warnings"]


@pytest.mark.asyncio
async def test_research_replaces_old_offer_edge_instead_of_duplicating_it():
    enricher = TutuGraphEnricher(client=FakeTutuClient())
    graph = await enricher.enrich(_bus_graph_for_decisions())
    refreshed = await enricher.enrich(graph)
    assert len(refreshed["edges"]) == 1
