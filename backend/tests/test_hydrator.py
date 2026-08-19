from __future__ import annotations

from copy import deepcopy

from domain.travel_planner.models import PlannerTurn
from domain.travel_planner.semantic_validation import validate_travel_draft_semantics
from services.travel_planner.draft_hydrator import (
    hydrate_llm_draft,
    strip_draft_for_llm,
)
from services.travel_planner.schema_validator import TravelSchemaValidator
from tests.factories import make_valid_draft, make_llm_draft


# ── helpers ─────────────────────────────────────────────────────────────

from typing import Any


def _make_turn(draft: dict[str, Any]) -> PlannerTurn:
    return PlannerTurn.model_validate(
        {
            "action": "create",
            "assistantMessage": "Готово",
            "draft": draft,
            "changedEntityIds": [],
        }
    )


# ── schemaVersion ───────────────────────────────────────────────────────

def test_hydrate_adds_schema_version():
    llm = make_llm_draft()
    assert "schemaVersion" not in llm

    result = hydrate_llm_draft(llm)

    assert result["schemaVersion"] == "draft-1.0.0"


def test_hydrate_overwrites_wrong_schema_version():
    llm = make_llm_draft()
    llm["schemaVersion"] = "wrong"

    result = hydrate_llm_draft(llm)

    assert result["schemaVersion"] == "draft-1.0.0"


# ── hotelSearchIntent ──────────────────────────────────────────────────

def test_hydrate_adds_hotel_intent_enabled_for_stay():
    llm = make_llm_draft()
    result = hydrate_llm_draft(llm)

    phuket = result["nodes"][1]
    assert phuket["id"] == "city_phuket"
    intent = phuket["hotelSearchIntent"]
    assert intent["enabled"] is True
    assert intent["desiredOptions"] == 3
    assert intent["selectionStrategy"] == "balanced"


def test_hydrate_adds_hotel_intent_disabled_for_origin():
    llm = make_llm_draft()
    result = hydrate_llm_draft(llm)

    samara = result["nodes"][0]
    assert samara["id"] == "city_samara"
    intent = samara["hotelSearchIntent"]
    assert intent["enabled"] is False
    assert intent["desiredOptions"] == 0


def test_hydrate_adds_hotel_intent_disabled_for_transit():
    llm = make_llm_draft()
    llm["nodes"].append(
        {
            "id": "city_moscow",
            "type": "city",
            "name": "Москва",
            "country": "Россия",
            "role": "transit",
            "required": False,
            "visitIntent": {
                "arriveOn": None,
                "departOn": None,
                "nights": 0,
                "purpose": "transit",
                "notes": "",
            },
        }
    )

    result = hydrate_llm_draft(llm)

    moscow = next(n for n in result["nodes"] if n["id"] == "city_moscow")
    assert moscow["hotelSearchIntent"]["enabled"] is False


def test_hydrate_preserves_previous_hotel_intent():
    previous = make_valid_draft()
    # Simulate user-customised hotel prefs in the previous draft.
    previous["nodes"][1]["hotelSearchIntent"]["stars"] = [4, 5]
    previous["nodes"][1]["hotelSearchIntent"]["breakfastIncluded"] = True

    llm = make_llm_draft()
    result = hydrate_llm_draft(llm, previous_draft=previous)

    phuket = result["nodes"][1]
    assert phuket["hotelSearchIntent"]["stars"] == [4, 5]
    assert phuket["hotelSearchIntent"]["breakfastIncluded"] is True


def test_hydrate_uses_default_for_new_city_even_with_previous():
    previous = make_valid_draft()
    llm = make_llm_draft()
    llm["nodes"].append(
        {
            "id": "city_bangkok",
            "type": "city",
            "name": "Бангкок",
            "country": "Таиланд",
            "role": "stopover",
            "required": False,
            "visitIntent": {
                "arriveOn": "2026-09-05",
                "departOn": "2026-09-07",
                "nights": 2,
                "purpose": "stay",
                "notes": "",
            },
        }
    )

    result = hydrate_llm_draft(llm, previous_draft=previous)

    bangkok = next(n for n in result["nodes"] if n["id"] == "city_bangkok")
    assert bangkok["hotelSearchIntent"]["enabled"] is True
    assert bangkok["hotelSearchIntent"]["desiredOptions"] == 3


def test_hydrate_does_not_overwrite_existing_hotel_intent():
    """If the LLM somehow returns hotelSearchIntent, keep it."""
    llm = make_llm_draft()
    llm["nodes"][1]["hotelSearchIntent"] = {
        "enabled": True,
        "desiredOptions": 5,
        "pricePerNightMax": 10000,
        "stars": [3],
        "minRating": 8.0,
        "breakfastIncluded": True,
        "freeCancellation": None,
        "hotelTypes": [],
        "hotelAmenities": [],
        "roomAmenities": [],
        "selectionStrategy": "cheapest",
        "notes": "near beach",
    }

    result = hydrate_llm_draft(llm)

    assert result["nodes"][1]["hotelSearchIntent"]["desiredOptions"] == 5
    assert result["nodes"][1]["hotelSearchIntent"]["pricePerNightMax"] == 10000


# ── transportIntents ────────────────────────────────────────────────────

def test_hydrate_converts_single_mode_to_intent():
    llm = make_llm_draft()
    result = hydrate_llm_draft(llm)

    stage = result["stages"][0]
    assert "transportModes" not in stage
    intents = stage["transportIntents"]
    assert len(intents) == 1
    assert intents[0]["mode"] == "avia"
    assert intents[0]["enabled"] is True
    assert intents[0]["desiredOptions"] == 3
    assert intents[0]["id"] == "intent_stage_samara_phuket_avia"


def test_hydrate_converts_multiple_modes_to_intents():
    llm = make_llm_draft()
    llm["stages"][0]["transportModes"] = ["avia", "railway"]

    result = hydrate_llm_draft(llm)

    intents = result["stages"][0]["transportIntents"]
    assert len(intents) == 2
    modes = [i["mode"] for i in intents]
    assert modes == ["avia", "railway"]
    ids = [i["id"] for i in intents]
    assert ids == [
        "intent_stage_samara_phuket_avia",
        "intent_stage_samara_phuket_railway",
    ]


def test_hydrate_defaults_to_avia_when_no_modes():
    llm = make_llm_draft()
    del llm["stages"][0]["transportModes"]

    result = hydrate_llm_draft(llm)

    intents = result["stages"][0]["transportIntents"]
    assert len(intents) == 1
    assert intents[0]["mode"] == "avia"


def test_hydrate_preserves_previous_transport_intents():
    previous = make_valid_draft()
    previous["stages"][0]["transportIntents"][0]["directOnly"] = True
    previous["stages"][0]["transportIntents"][0]["priceMax"] = 50000

    llm = make_llm_draft()
    result = hydrate_llm_draft(llm, previous_draft=previous)

    intent = result["stages"][0]["transportIntents"][0]
    assert intent["directOnly"] is True
    assert intent["priceMax"] == 50000


def test_hydrate_regenerates_intents_when_modes_change():
    previous = make_valid_draft()
    previous["stages"][0]["transportIntents"][0]["directOnly"] = True

    llm = make_llm_draft()
    llm["stages"][0]["transportModes"] = ["railway"]

    result = hydrate_llm_draft(llm, previous_draft=previous)

    intents = result["stages"][0]["transportIntents"]
    assert len(intents) == 1
    assert intents[0]["mode"] == "railway"
    # Previous avia customisations are gone — modes changed.
    assert intents[0]["directOnly"] is None


def test_hydrate_does_not_overwrite_existing_transport_intents():
    """If the LLM returns full transportIntents, keep them."""
    llm = make_llm_draft()
    llm["stages"][0].pop("transportModes", None)
    llm["stages"][0]["transportIntents"] = [
        {
            "id": "custom_intent",
            "mode": "bus",
            "enabled": True,
            "desiredOptions": 1,
            "optimizeFor": "price",
            "directOnly": True,
            "priceMax": 2000,
            "originPointHint": None,
            "destinationPointHint": None,
            "carrierHints": [],
            "serviceClassHint": None,
            "notes": "",
        }
    ]

    result = hydrate_llm_draft(llm)

    intents = result["stages"][0]["transportIntents"]
    assert len(intents) == 1
    assert intents[0]["id"] == "custom_intent"
    assert intents[0]["mode"] == "bus"


def test_hydrate_drops_transport_modes_when_intents_present():
    """transportModes is redundant when transportIntents already exists."""
    llm = make_llm_draft()
    llm["stages"][0]["transportIntents"] = [
        {
            "id": "intent_x",
            "mode": "avia",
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
    ]
    llm["stages"][0]["transportModes"] = ["avia"]

    result = hydrate_llm_draft(llm)

    assert "transportModes" not in result["stages"][0]


# ── unresolved ──────────────────────────────────────────────────────────

def test_hydrate_no_unresolved_when_everything_known():
    llm = make_llm_draft()
    result = hydrate_llm_draft(llm)

    assert result["unresolved"] == []


def test_hydrate_adds_missing_start_date():
    llm = make_llm_draft()
    llm["tripIntent"]["startDate"] = None

    result = hydrate_llm_draft(llm)

    codes = {item["code"] for item in result["unresolved"]}
    assert "missing_start_date" in codes


def test_hydrate_adds_missing_stage_date():
    llm = make_llm_draft()
    llm["stages"][0]["departureDate"] = None

    result = hydrate_llm_draft(llm)

    codes = {item["code"] for item in result["unresolved"]}
    assert "missing_stage_date" in codes


def test_hydrate_adds_missing_stay_dates():
    llm = make_llm_draft()
    # Phuket has nights=8, so hotel is enabled, but remove arrival date.
    llm["nodes"][1]["visitIntent"]["arriveOn"] = None

    result = hydrate_llm_draft(llm)

    codes = {item["code"] for item in result["unresolved"]}
    assert "missing_stay_dates" in codes


def test_hydrate_adds_missing_passenger_ages():
    llm = make_llm_draft()
    llm["travellers"]["children"] = 2
    llm["travellers"]["childrenAges"] = []

    result = hydrate_llm_draft(llm)

    codes = {item["code"] for item in result["unresolved"]}
    assert "missing_passenger_ages" in codes


def test_hydrate_no_missing_passenger_ages_when_provided():
    llm = make_llm_draft()
    llm["travellers"]["children"] = 2
    llm["travellers"]["childrenAges"] = [5, 10]

    result = hydrate_llm_draft(llm)

    codes = {item["code"] for item in result["unresolved"]}
    assert "missing_passenger_ages" not in codes


def test_hydrate_unresolved_always_rebuilt():
    """Even if the LLM somehow returns unresolved, it is overwritten."""
    llm = make_llm_draft()
    llm["unresolved"] = [
        {"code": "other", "message": "bogus", "blocking": False}]

    result = hydrate_llm_draft(llm)

    # All dates are present, no children → unresolved should be empty.
    assert result["unresolved"] == []


# ── purity ──────────────────────────────────────────────────────────────

def test_hydrate_does_not_mutate_input():
    llm = make_llm_draft()
    original = deepcopy(llm)

    hydrate_llm_draft(llm)

    assert llm == original


def test_strip_does_not_mutate_input():
    full = make_valid_draft()
    original = deepcopy(full)

    strip_draft_for_llm(full)

    assert full == original


# ── strip_draft_for_llm ────────────────────────────────────────────────

def test_strip_removes_schema_version():
    full = make_valid_draft()

    stripped = strip_draft_for_llm(full)

    assert "schemaVersion" not in stripped


def test_strip_removes_unresolved():
    full = make_valid_draft()

    stripped = strip_draft_for_llm(full)

    assert "unresolved" not in stripped


def test_strip_removes_hotel_search_intent():
    full = make_valid_draft()

    stripped = strip_draft_for_llm(full)

    for node in stripped["nodes"]:
        assert "hotelSearchIntent" not in node


def test_strip_converts_transport_intents_to_modes():
    full = make_valid_draft()

    stripped = strip_draft_for_llm(full)

    for stage in stripped["stages"]:
        assert "transportIntents" not in stage
        assert "transportModes" in stage
        assert isinstance(stage["transportModes"], list)
        assert len(stage["transportModes"]) >= 1


def test_strip_deduplicates_transport_modes():
    full = make_valid_draft()
    # Add a second avia intent to stage 0.
    full["stages"][0]["transportIntents"].append(
        {
            "id": "intent_avia_2",
            "mode": "avia",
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
    )

    stripped = strip_draft_for_llm(full)

    assert stripped["stages"][0]["transportModes"] == ["avia"]


def test_strip_preserves_other_fields():
    full = make_valid_draft()

    stripped = strip_draft_for_llm(full)

    assert stripped["tripIntent"] == full["tripIntent"]
    assert stripped["travellers"] == full["travellers"]
    assert stripped["routeChoiceGroups"] == full["routeChoiceGroups"]
    assert stripped["assumptions"] == full["assumptions"]
    assert len(stripped["nodes"]) == len(full["nodes"])
    assert len(stripped["stages"]) == len(full["stages"])


# ── roundtrip: strip → hydrate → validate ──────────────────────────────

def test_strip_then_hydrate_passes_full_schema_validation():
    full = make_valid_draft()
    stripped = strip_draft_for_llm(full)
    rehydrated = hydrate_llm_draft(stripped)

    validator = TravelSchemaValidator()
    issues = validator.validate_turn(_make_turn(rehydrated))

    assert issues == []


def test_strip_then_hydrate_passes_semantic_validation():
    full = make_valid_draft()
    stripped = strip_draft_for_llm(full)
    rehydrated = hydrate_llm_draft(stripped)

    issues = validate_travel_draft_semantics(rehydrated)

    assert issues == []


# ── full validation of a fresh hydrated draft ──────────────────────────

def test_hydrated_llm_draft_passes_full_schema_validation():
    llm = make_llm_draft()
    hydrated = hydrate_llm_draft(llm)

    validator = TravelSchemaValidator()
    issues = validator.validate_turn(_make_turn(hydrated))

    assert issues == []


def test_hydrated_llm_draft_passes_semantic_validation():
    llm = make_llm_draft()
    hydrated = hydrate_llm_draft(llm)

    issues = validate_travel_draft_semantics(hydrated)

    assert issues == []
