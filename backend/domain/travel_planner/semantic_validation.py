from __future__ import annotations

from collections import defaultdict, deque
from datetime import date
from typing import Any, Iterable

from domain.travel_planner.models import ValidationIssue


FORBIDDEN_DRAFT_KEYS = {
    "availability",
    "booking",
    "fallbackUrl",
    "primaryUrl",
    "providerOfferId",
    "providerRefs",
}


def _issue(code: str, path: str, message: str) -> ValidationIssue:
    return ValidationIssue(code=code, path=path, message=message)


def _duplicates(values: Iterable[str]) -> set[str]:
    seen: set[str] = set()
    repeated: set[str] = set()
    for value in values:
        if value in seen:
            repeated.add(value)
        seen.add(value)
    return repeated


def _parse_date(value: Any) -> date | None:
    if not isinstance(value, str):
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        return None


def _find_forbidden_keys(value: Any, path: str = "$.draft") -> list[ValidationIssue]:
    issues: list[ValidationIssue] = []
    if isinstance(value, dict):
        for key, child in value.items():
            child_path = f"{path}.{key}"
            if key in FORBIDDEN_DRAFT_KEYS:
                issues.append(
                    _issue(
                        "forbidden_provider_field",
                        child_path,
                        f"Field {key!r} is forbidden in an LLM draft",
                    )
                )
            issues.extend(_find_forbidden_keys(child, child_path))
    elif isinstance(value, list):
        for index, child in enumerate(value):
            issues.extend(_find_forbidden_keys(child, f"{path}[{index}]"))
    return issues


def _validate_stable_city_ids(
    draft: dict[str, Any],
    previous_draft: dict[str, Any] | None,
) -> list[ValidationIssue]:
    if not previous_draft:
        return []
    old_by_identity = {
        (
            str(node.get("name", "")).casefold(),
            str(node.get("country") or "").casefold(),
        ): node.get("id")
        for node in previous_draft.get("nodes", [])
        if isinstance(node, dict)
    }
    issues: list[ValidationIssue] = []
    for index, node in enumerate(draft.get("nodes", [])):
        if not isinstance(node, dict):
            continue
        identity = (
            str(node.get("name", "")).casefold(),
            str(node.get("country") or "").casefold(),
        )
        old_id = old_by_identity.get(identity)
        if old_id is not None and old_id != node.get("id"):
            issues.append(
                _issue(
                    "unstable_city_id",
                    f"$.draft.nodes[{index}].id",
                    f"Existing city must keep id {old_id!r}",
                )
            )
    return issues


def validate_travel_draft_semantics(
    draft: dict[str, Any],
    *,
    previous_draft: dict[str, Any] | None = None,
) -> list[ValidationIssue]:
    issues: list[ValidationIssue] = []
    issues.extend(_find_forbidden_keys(draft))
    issues.extend(_validate_stable_city_ids(draft, previous_draft))

    nodes = [item for item in draft.get("nodes", []) if isinstance(item, dict)]
    stages = [item for item in draft.get("stages", []) if isinstance(item, dict)]
    choice_groups = [
        item
        for item in draft.get("routeChoiceGroups", [])
        if isinstance(item, dict)
    ]

    namespaces: list[tuple[str, list[str]]] = [
        ("node", [str(item.get("id")) for item in nodes]),
        ("stage", [str(item.get("id")) for item in stages]),
        ("choice_group", [str(item.get("id")) for item in choice_groups]),
    ]
    option_ids: list[str] = []
    intent_ids: list[str] = []
    for group in choice_groups:
        option_ids.extend(
            str(option.get("id"))
            for option in group.get("options", [])
            if isinstance(option, dict)
        )
    for stage in stages:
        intent_ids.extend(
            str(intent.get("id"))
            for intent in stage.get("transportIntents", [])
            if isinstance(intent, dict)
        )
    namespaces.extend([("choice_option", option_ids), ("transport_intent", intent_ids)])
    for namespace, values in namespaces:
        for duplicate in sorted(_duplicates(values)):
            issues.append(
                _issue(
                    "duplicate_id",
                    "$.draft",
                    f"Duplicate {namespace} id: {duplicate}",
                )
            )

    node_ids = {str(node.get("id")) for node in nodes}
    stage_by_id = {str(stage.get("id")): stage for stage in stages}
    adjacency: dict[str, set[str]] = defaultdict(set)
    for index, stage in enumerate(stages):
        source = str(stage.get("fromCityNodeId"))
        target = str(stage.get("toCityNodeId"))
        if source not in node_ids:
            issues.append(
                _issue(
                    "missing_stage_source",
                    f"$.draft.stages[{index}].fromCityNodeId",
                    f"Unknown city node id: {source}",
                )
            )
        if target not in node_ids:
            issues.append(
                _issue(
                    "missing_stage_target",
                    f"$.draft.stages[{index}].toCityNodeId",
                    f"Unknown city node id: {target}",
                )
            )
        if source == target:
            issues.append(
                _issue(
                    "stage_self_loop",
                    f"$.draft.stages[{index}]",
                    "A stage cannot start and end in the same city",
                )
            )
        adjacency[source].add(target)

    for group_index, group in enumerate(choice_groups):
        for option_index, option in enumerate(group.get("options", [])):
            if not isinstance(option, dict):
                continue
            stage_ids = [str(value) for value in option.get("stageIds", [])]
            option_path = (
                f"$.draft.routeChoiceGroups[{group_index}]"
                f".options[{option_index}].stageIds"
            )
            for stage_id in stage_ids:
                if stage_id not in stage_by_id:
                    issues.append(
                        _issue(
                            "missing_choice_stage",
                            option_path,
                            f"Unknown stage id: {stage_id}",
                        )
                    )
            known_stages = [stage_by_id[value] for value in stage_ids if value in stage_by_id]
            for left, right in zip(known_stages, known_stages[1:]):
                if left.get("toCityNodeId") != right.get("fromCityNodeId"):
                    issues.append(
                        _issue(
                            "discontinuous_choice_route",
                            option_path,
                            (
                                f"Stage {left.get('id')} ends at "
                                f"{left.get('toCityNodeId')}, but stage "
                                f"{right.get('id')} starts at "
                                f"{right.get('fromCityNodeId')}"
                            ),
                        )
                    )

    origins = {
        str(node.get("id"))
        for node in nodes
        if node.get("role") == "origin"
    }
    if origins:
        reachable = set(origins)
        queue = deque(origins)
        while queue:
            current = queue.popleft()
            for target in adjacency.get(current, set()):
                if target not in reachable:
                    reachable.add(target)
                    queue.append(target)
        for index, node in enumerate(nodes):
            node_id = str(node.get("id"))
            if node.get("required") is True and node_id not in reachable:
                issues.append(
                    _issue(
                        "unreachable_required_city",
                        f"$.draft.nodes[{index}]",
                        f"Required city {node_id} is not reachable from an origin",
                    )
                )

    trip = draft.get("tripIntent", {})
    start = _parse_date(trip.get("startDate"))
    end = _parse_date(trip.get("endDate"))
    if start and end and start > end:
        issues.append(
            _issue(
                "invalid_trip_dates",
                "$.draft.tripIntent",
                "startDate must not be after endDate",
            )
        )

    if trip.get("tripType") == "round_trip" and origins:
        has_return = any(
            str(stage.get("toCityNodeId")) in origins
            and str(stage.get("fromCityNodeId")) not in origins
            for stage in stages
        )
        if not has_return:
            issues.append(
                _issue(
                    "missing_round_trip_return",
                    "$.draft.stages",
                    "round_trip requires a stage returning to an origin city",
                )
            )

    for index, node in enumerate(nodes):
        visit = node.get("visitIntent") or {}
        arrive = _parse_date(visit.get("arriveOn"))
        depart = _parse_date(visit.get("departOn"))
        nights = visit.get("nights")
        if arrive and depart and arrive > depart:
            issues.append(
                _issue(
                    "invalid_visit_dates",
                    f"$.draft.nodes[{index}].visitIntent",
                    "arriveOn must not be after departOn",
                )
            )
        if arrive and depart and isinstance(nights, int):
            expected = (depart - arrive).days
            if abs(expected - nights) > 1:
                issues.append(
                    _issue(
                        "inconsistent_nights",
                        f"$.draft.nodes[{index}].visitIntent.nights",
                        f"Expected approximately {expected} nights from visit dates",
                    )
                )

    travellers = draft.get("travellers", {})
    ages = travellers.get("childrenAges") or []
    expected_ages = int(travellers.get("children", 0)) + int(
        travellers.get("infants", 0)
    )
    if ages and len(ages) != expected_ages:
        issues.append(
            _issue(
                "inconsistent_children_ages",
                "$.draft.travellers.childrenAges",
                (
                    f"Expected {expected_ages} ages for children and infants, "
                    f"got {len(ages)}"
                ),
            )
        )

    unresolved_codes = {
        item.get("code")
        for item in draft.get("unresolved", [])
        if isinstance(item, dict)
    }
    if trip.get("startDate") is None and "missing_start_date" not in unresolved_codes:
        issues.append(
            _issue(
                "unreported_missing_start_date",
                "$.draft.unresolved",
                "Missing startDate must be reported as missing_start_date",
            )
        )
    if (
        any(stage.get("departureDate") is None for stage in stages)
        and "missing_stage_date" not in unresolved_codes
    ):
        issues.append(
            _issue(
                "unreported_missing_stage_date",
                "$.draft.unresolved",
                "Missing stage departure dates must be reported as missing_stage_date",
            )
        )
    missing_hotel_dates = any(
        (node.get("hotelSearchIntent") or {}).get("enabled") is True
        and (
            (node.get("visitIntent") or {}).get("arriveOn") is None
            or (node.get("visitIntent") or {}).get("departOn") is None
        )
        for node in nodes
    )
    if missing_hotel_dates and "missing_stay_dates" not in unresolved_codes:
        issues.append(
            _issue(
                "unreported_missing_stay_dates",
                "$.draft.unresolved",
                "Enabled hotel search without stay dates must report missing_stay_dates",
            )
        )
    if (
        expected_ages > 0
        and not ages
        and "missing_passenger_ages" not in unresolved_codes
    ):
        issues.append(
            _issue(
                "unreported_missing_passenger_ages",
                "$.draft.unresolved",
                "Unknown child ages must be reported as missing_passenger_ages",
            )
        )

    return issues
