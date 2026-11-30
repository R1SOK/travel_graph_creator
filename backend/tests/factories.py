from __future__ import annotations

from copy import deepcopy
from typing import Any


def make_hotel_intent(*, enabled: bool = False) -> dict[str, Any]:
    return {
        "enabled": enabled,
        "desiredOptions": 3 if enabled else 0,
        "pricePerNightMax": None,
        "stars": [],
        "minRating": None,
        "breakfastIncluded": None,
        "freeCancellation": None,
        "hotelTypes": [],
        "hotelAmenities": [],
        "roomAmenities": [],
        "selectionStrategy": "balanced",
        "notes": "",
    }


def make_transport_intent(intent_id: str, mode: str = "avia") -> dict[str, Any]:
    return {
        "id": intent_id,
        "mode": mode,
        "enabled": True,
        "desiredOptions": 3,
        "optimizeFor": "balanced",
        "directOnly": None,
        "priceMax": None,
        "originPointHint": None,
        "destinationPointHint": None,
        "carrierHints": [],
        "serviceClassHint": None,
        "notes": "",
    }


def make_valid_draft() -> dict[str, Any]:
    return {
        "schemaVersion": "draft-1.0.0",
        "tripIntent": {
            "title": "Самара — Пхукет",
            "tripType": "round_trip",
            "optimizationGoal": "balanced",
            "startDate": "2026-09-01",
            "endDate": "2026-09-10",
            "dateFlexibilityDays": 0,
            "currency": "RUB",
            "budgetTotalMax": None,
            "notes": "",
        },
        "travellers": {
            "adults": 1,
            "children": 0,
            "infants": 0,
            "childrenAges": [],
        },
        "nodes": [
            {
                "id": "city_samara",
                "type": "city",
                "name": "Самара",
                "country": "Россия",
                "role": "origin",
                "required": True,
                "visitIntent": {
                    "arriveOn": None,
                    "departOn": "2026-09-01",
                    "nights": 0,
                    "purpose": "start",
                    "notes": "",
                },
                "hotelSearchIntent": make_hotel_intent(),
            },
            {
                "id": "city_phuket",
                "type": "city",
                "name": "Пхукет",
                "country": "Таиланд",
                "role": "destination",
                "required": True,
                "visitIntent": {
                    "arriveOn": "2026-09-02",
                    "departOn": "2026-09-10",
                    "nights": 8,
                    "purpose": "stay",
                    "notes": "Больше моря",
                },
                "hotelSearchIntent": make_hotel_intent(enabled=True),
            },
        ],
        "stages": [
            {
                "id": "stage_samara_phuket",
                "fromCityNodeId": "city_samara",
                "toCityNodeId": "city_phuket",
                "orderHint": 0,
                "departureDate": "2026-09-01",
                "label": "Самара — Пхукет",
                "required": True,
                "transportIntents": [
                    make_transport_intent("intent_samara_phuket")
                ],
            },
            {
                "id": "stage_phuket_samara",
                "fromCityNodeId": "city_phuket",
                "toCityNodeId": "city_samara",
                "orderHint": 1,
                "departureDate": "2026-09-10",
                "label": "Пхукет — Самара",
                "required": True,
                "transportIntents": [
                    make_transport_intent("intent_phuket_samara")
                ],
            },
        ],
        "routeChoiceGroups": [],
        "assumptions": [],
        "unresolved": [],
    }


def copy_valid_draft() -> dict[str, Any]:
    return deepcopy(make_valid_draft())


def make_llm_draft() -> dict[str, Any]:
    """Minimal draft as an LLM would return it (no hotelSearchIntent,                                                       
    no transportIntents, no unresolved, no schemaVersion)."""
    return {
        "tripIntent": {
            "title": "Самара — Пхукет",
            "tripType": "round_trip",
            "optimizationGoal": "balanced",
            "startDate": "2026-09-01",
            "endDate": "2026-09-10",
            "dateFlexibilityDays": 0,
            "currency": "RUB",
            "budgetTotalMax": None,
            "notes": "",
        },
        "travellers": {
            "adults": 1,
            "children": 0,
            "infants": 0,
            "childrenAges": [],
        },
        "nodes": [
            {
                "id": "city_samara",
                "type": "city",
                "name": "Самара",
                "country": "Россия",
                "role": "origin",
                "required": True,
                "visitIntent": {
                    "arriveOn": None,
                    "departOn": "2026-09-01",
                    "nights": 0,
                    "purpose": "start",
                    "notes": "",
                },
            },
            {
                "id": "city_phuket",
                "type": "city",
                "name": "Пхукет",
                "country": "Таиланд",
                "role": "destination",
                "required": True,
                "visitIntent": {
                    "arriveOn": "2026-09-02",
                    "departOn": "2026-09-10",
                    "nights": 8,
                    "purpose": "stay",
                    "notes": "Больше моря",
                },
            },
        ],
        "stages": [
            {
                "id": "stage_samara_phuket",
                "fromCityNodeId": "city_samara",
                "toCityNodeId": "city_phuket",
                "orderHint": 0,
                "departureDate": "2026-09-01",
                "label": "Самара — Пхукет",
                "required": True,
                "transportModes": ["avia"],
            },
            {
                "id": "stage_phuket_samara",
                "fromCityNodeId": "city_phuket",
                "toCityNodeId": "city_samara",
                "orderHint": 1,
                "departureDate": "2026-09-10",
                "label": "Пхукет — Самара",
                "required": True,
                "transportModes": ["avia"],
            },
        ],
        "routeChoiceGroups": [],
        "assumptions": [],
    }
