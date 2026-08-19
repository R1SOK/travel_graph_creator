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
async def test_enrichment_adds_real_provider_offers_and_hotels():
    draft = make_valid_draft()
    draft["stages"][0]["transportIntents"] = [
        make_transport_intent("intent-bus", mode="bus")
    ]
    draft["stages"][1]["transportIntents"][0]["enabled"] = False
    graph = draft_graph_projector.project(
        draft=draft,
        source_graph={},
        stream_id=UUID("12345678-1234-5678-1234-567812345678"),
    )

    enriched = await TutuGraphEnricher(client=FakeTutuClient()).enrich(graph)

    assert enriched["meta"]["providers"] == ["tutu-mcp"]
    assert enriched["edges"][0]["options"][0]["price"]["amount"] == 2100
    assert enriched["edges"][0]["options"][0]["booking"]["primaryUrl"].startswith("https://")
    hotels = [node for node in enriched["nodes"] if node["type"] == "hotel"]
    assert hotels[0]["summary"]["bestOffer"]["price"]["basis"] == "stay_total"
    assert hotels[0]["photos"] == ["https://cdn.tutu.ru/hotel.jpg"]
    assert TravelSchemaValidator().validate_graph(enriched) == []
