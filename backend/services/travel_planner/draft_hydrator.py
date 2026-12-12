from __future__ import annotations

from copy import deepcopy
from typing import Any


def hydrate_llm_draft(
    raw_draft: dict[str, Any],
    previous_draft: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Convert a lightweight LLM draft into a full ``draft-1.0.0`` object.                                                  

    The function is **pure** — it never mutates its arguments.                                                              
    """
    draft = deepcopy(raw_draft)

    # Older models and saved drafts may omit the optional mood field.
    trip = draft.get("tripIntent")
    previous_trip = (previous_draft or {}).get("tripIntent") or {}
    if isinstance(trip, dict) and "vibe" not in trip and "vibe" in previous_trip:
        trip["vibe"] = deepcopy(previous_trip["vibe"])

    # 1. schemaVersion — always fixed
    draft["schemaVersion"] = "draft-1.0.0"

    # 2. hotelSearchIntent for every city node
    prev_hotel = _index_previous_hotel_intents(previous_draft)
    for node in draft.get("nodes", []):
        if not isinstance(node, dict):
            continue
        if "hotelSearchIntent" not in node:
            node["hotelSearchIntent"] = _build_hotel_intent(node, prev_hotel)

    # 3. transportIntents from transportModes
    prev_transport = _index_previous_transport_intents(previous_draft)
    for stage in draft.get("stages", []):
        if not isinstance(stage, dict):
            continue
        if "transportIntents" not in stage:
            modes = stage.pop("transportModes", ["avia"])
            stage["transportIntents"] = _build_transport_intents(
                stage, modes, prev_transport,
            )
        else:
            # LLM may still include transportModes alongside full intents
            # when editing an existing draft — drop the redundant key.
            stage.pop("transportModes", None)

    # 4. unresolved — always rebuilt deterministically
    draft["unresolved"] = _build_unresolved(draft)

    return draft


def strip_draft_for_llm(draft: dict[str, Any]) -> dict[str, Any]:
    """Return a lightweight copy suitable for the LLM system prompt.                                                        

    Inverse of :func:`hydrate_llm_draft` — removes fields the LLM must                                                      
    not generate so that the model context stays small and consistent                                                       
    with the LLM-facing JSON Schema.                                                                                        
    """
    result = deepcopy(draft)
    result.pop("schemaVersion", None)
    result.pop("unresolved", None)

    for node in result.get("nodes", []):
        if isinstance(node, dict):
            node.pop("hotelSearchIntent", None)

    for stage in result.get("stages", []):
        if not isinstance(stage, dict):
            continue
        intents = stage.pop("transportIntents", [])
        # Deduplicate while preserving order.
        seen: set[str] = set()
        modes: list[str] = []
        for intent in intents:
            if not isinstance(intent, dict):
                continue
            mode = intent.get("mode", "avia")
            if mode not in seen:
                seen.add(mode)
                modes.append(mode)
        stage["transportModes"] = modes or ["avia"]

    return result


_DEFAULT_HOTEL_INTENT: dict[str, Any] = {
    "enabled": False,
    "desiredOptions": 0,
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


def _make_hotel_intent(*, enabled: bool) -> dict[str, Any]:
    intent = dict(_DEFAULT_HOTEL_INTENT)
    intent["enabled"] = enabled
    intent["desiredOptions"] = 3 if enabled else 0
    return intent


def _index_previous_hotel_intents(
    previous: dict[str, Any] | None,
) -> dict[str, dict[str, Any]]:
    if not previous:
        return {}
    return {
        str(node["id"]): deepcopy(node["hotelSearchIntent"])
        for node in previous.get("nodes", [])
        if isinstance(node, dict)
        and isinstance(node.get("hotelSearchIntent"), dict)
    }


def _should_enable_hotel(node: dict[str, Any]) -> bool:
    visit = node.get("visitIntent") or {}
    nights = visit.get("nights")
    purpose = visit.get("purpose")
    if purpose in ("start", "transit"):
        return False
    if isinstance(nights, int) and nights > 0:
        return True
    if purpose in ("stay", "activity_base", "mixed"):
        return True
    return False


def _build_hotel_intent(
    node: dict[str, Any],
    previous_intents: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    node_id = str(node.get("id", ""))
    prev = previous_intents.get(node_id)
    if prev is not None:
        return deepcopy(prev)
    return _make_hotel_intent(enabled=_should_enable_hotel(node))


_DEFAULT_TRANSPORT_FIELDS: dict[str, Any] = {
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


def _make_transport_intent(intent_id: str, mode: str) -> dict[str, Any]:
    intent: dict[str, Any] = {"id": intent_id, "mode": mode}
    intent.update(_DEFAULT_TRANSPORT_FIELDS)
    return intent


def _index_previous_transport_intents(
    previous: dict[str, Any] | None,
) -> dict[str, list[dict[str, Any]]]:
    """Map ``stage_id -> [transportIntent, ...]`` from the previous draft."""
    if not previous:
        return {}
    result: dict[str, list[dict[str, Any]]] = {}
    for stage in previous.get("stages", []):
        if not isinstance(stage, dict):
            continue
        stage_id = str(stage.get("id", ""))
        intents = stage.get("transportIntents")
        if isinstance(intents, list) and intents:
            result[stage_id] = deepcopy(intents)
    return result


def _build_transport_intents(
    stage: dict[str, Any],
    modes: list[str],
    previous_transport: dict[str, list[dict[str, Any]]],
) -> list[dict[str, Any]]:
    stage_id = str(stage.get("id", ""))

    prev_intents = previous_transport.get(stage_id, [])
    prev_modes = {
        str(intent.get("mode"))
        for intent in prev_intents
        if isinstance(intent, dict)
    }
    requested_modes = set(modes) if modes else set()

    # If the stage existed before with the exact same set of modes,
    # reuse the previous intents (preserving user-customised fields).
    if prev_modes and prev_modes == requested_modes:
        return deepcopy(prev_intents)

    return [
        _make_transport_intent(f"intent_{stage_id}_{mode}", mode)
        for mode in (modes or ["avia"])
    ]


def _build_unresolved(draft: dict[str, Any]) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    trip = draft.get("tripIntent") or {}
    stages = [s for s in draft.get("stages", []) if isinstance(s, dict)]
    nodes = [n for n in draft.get("nodes", []) if isinstance(n, dict)]
    travellers = draft.get("travellers") or {}

    if trip.get("startDate") is None:
        items.append({
            "code": "missing_start_date",
            "message": "Дата начала поездки не указана",
            "blocking": False,
        })

    if any(stage.get("departureDate") is None for stage in stages):
        items.append({
            "code": "missing_stage_date",
            "message": "Даты отправления некоторых этапов неизвестны",
            "blocking": True,
        })

    hotel_dates_missing = any(
        (node.get("hotelSearchIntent") or {}).get("enabled") is True
        and (
            (node.get("visitIntent") or {}).get("arriveOn") is None
            or (node.get("visitIntent") or {}).get("departOn") is None
        )
        for node in nodes
    )
    if hotel_dates_missing:
        items.append({
            "code": "missing_stay_dates",
            "message": "Даты проживания для поиска отелей неизвестны",
            "blocking": True,
        })

    expected_child_count = int(travellers.get("children", 0)) + int(
        travellers.get("infants", 0),
    )
    ages = travellers.get("childrenAges") or []
    if expected_child_count > 0 and not ages:
        items.append({
            "code": "missing_passenger_ages",
            "message": "Возраст детей неизвестен",
            "blocking": False,
        })

    return items
