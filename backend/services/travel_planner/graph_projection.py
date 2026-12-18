from __future__ import annotations

from copy import deepcopy
from datetime import datetime, timezone
from typing import Any
from uuid import UUID

from domain.travel_planner.active_route import carry_route_choices
from infrastructure.models.prompts import PROMPT_VERSION


def extract_planning_draft(graph: dict[str, Any]) -> dict[str, Any] | None:
    if graph.get("schemaVersion") == "draft-1.0.0":
        return deepcopy(graph)
    extensions = graph.get("extensions")
    if not isinstance(extensions, dict):
        return None
    draft = extensions.get("planningDraft")
    if isinstance(draft, dict) and draft.get("schemaVersion") == "draft-1.0.0":
        return deepcopy(draft)
    return None


class DraftGraphProjector:
    """Deterministically projects LLM intent into a provider-safe graph snapshot."""

    def project(
        self,
        *,
        draft: dict[str, Any],
        source_graph: dict[str, Any],
        stream_id: UUID,
        source_message: str | None = None,
    ) -> dict[str, Any]:
        source_nodes = {
            str(node.get("id")): node
            for node in source_graph.get("nodes", [])
            if isinstance(node, dict) and node.get("id")
        }
        previous_draft = extract_planning_draft(source_graph)
        previous_stages = {
            str(stage.get("id")): stage
            for stage in (previous_draft or {}).get("stages", [])
            if isinstance(stage, dict)
        }
        previous_cities = {
            str(node.get("id")): node
            for node in (previous_draft or {}).get("nodes", [])
            if isinstance(node, dict)
        }
        city_ids = {str(node["id"]) for node in draft.get("nodes", [])}
        unchanged_city_search_ids = {
            str(node["id"])
            for node in draft.get("nodes", [])
            if _same_city_search(node, previous_cities.get(str(node["id"])))
        }

        nodes = [
            self._project_city(node, source_nodes.get(str(node["id"])))
            for node in draft.get("nodes", [])
        ]
        nodes.extend(
            deepcopy(node)
            for node in source_nodes.values()
            if node.get("type") == "hotel"
            and node.get("parentCityId") in city_ids
            and node.get("parentCityId") in unchanged_city_search_ids
        )

        stages = [self._project_stage(stage) for stage in draft.get("stages", [])]
        stage_ids = {str(stage["id"]) for stage in stages}
        unchanged_stage_ids = {
            str(stage["id"])
            for stage in draft.get("stages", [])
            if previous_stages.get(str(stage["id"])) == stage
        }
        all_node_ids = {str(node["id"]) for node in nodes}

        edges = [
            deepcopy(edge)
            for edge in source_graph.get("edges", [])
            if isinstance(edge, dict)
            and edge.get("stageId") in stage_ids
            and edge.get("stageId") in unchanged_stage_ids
            and edge.get("fromNodeId") in all_node_ids
            and edge.get("toNodeId") in all_node_ids
        ]
        edge_ids = {str(edge.get("id")) for edge in edges}
        hotel_ids = {
            str(node.get("id")) for node in nodes if node.get("type") == "hotel"
        }
        selections = source_graph.get("selections") or {}
        transport_selections = [
            deepcopy(item)
            for item in selections.get("transport", [])
            if isinstance(item, dict)
            and item.get("stageId") in stage_ids
            and item.get("edgeId") in edge_ids
        ]
        hotel_selections = [
            deepcopy(item)
            for item in selections.get("hotels", [])
            if isinstance(item, dict)
            and item.get("cityNodeId") in city_ids
            and item.get("hotelNodeId") in hotel_ids
        ]

        source_meta = source_graph.get("meta") or {}
        warnings = [
            {
                "code": item["code"],
                "message": item["message"],
                "entityId": None,
                "severity": "warning" if item.get("blocking") else "info",
            }
            for item in draft.get("unresolved", [])
        ]
        existing_extensions = source_graph.get("extensions")
        extensions = (
            deepcopy(existing_extensions)
            if isinstance(existing_extensions, dict)
            else {}
        )
        if isinstance(extensions.get("rejectedTransportOptions"), list):
            extensions["rejectedTransportOptions"] = [item for item in extensions["rejectedTransportOptions"]
                if isinstance(item, dict) and item.get("stageId") in unchanged_stage_ids]
        groups = draft.get("routeChoiceGroups", [])
        route_selections = carry_route_choices(source_graph, groups)
        extensions.update(
            {
                "planningDraft": deepcopy(draft),
                "routeChoiceGroups": deepcopy(groups),
                "assumptions": deepcopy(draft.get("assumptions", [])),
                "tripIntent": deepcopy(draft.get("tripIntent", {})),
            }
        )

        mood = (draft.get("tripIntent") or {}).get("vibe")
        previous_mood = (previous_draft or {}).get("tripIntent", {}).get("vibe")
        previous_state = extensions.get("vibe")
        if isinstance(mood, dict) and mood.get("summary", "").strip():
            same = mood == previous_mood and isinstance(previous_state, dict)
            extensions["vibe"] = {
                **deepcopy(mood),
                "status": previous_state.get("status", "suggested") if same else "suggested",
                "sourceText": previous_state.get("sourceText", "") if same else (source_message or "")[:1000],
            }
        else:
            extensions.pop("vibe", None)

        graph_id = source_graph.get("graphId")
        if not isinstance(graph_id, str) or not graph_id:
            graph_id = f"graph_{stream_id.hex}"

        return {
            "schemaVersion": "1.0.0",
            "graphId": graph_id,
            "generatedAt": datetime.now(timezone.utc).isoformat(),
            "locale": source_graph.get("locale") or "ru-RU",
            "currency": draft.get("tripIntent", {}).get("currency") or "RUB",
            "tripContext": deepcopy(draft.get("travellers", {})),
            "nodes": nodes,
            "stages": stages,
            "edges": edges,
            "selections": {
                "transport": transport_selections,
                "hotels": hotel_selections,
                **({"routes": route_selections} if route_selections else {}),
            },
            "meta": {
                "providers": deepcopy(source_meta.get("providers", [])),
                "warnings": warnings,
                "generation": {
                    "generator": "GigaChat-3-Ultra",
                    "promptVersion": PROMPT_VERSION,
                },
            },
            "extensions": extensions,
        }

    @staticmethod
    def _project_city(
        node: dict[str, Any],
        source: dict[str, Any] | None,
    ) -> dict[str, Any]:
        source = source if isinstance(source, dict) and source.get("type") == "city" else {}
        visit = node.get("visitIntent") or {}
        extensions = deepcopy(source.get("extensions") or {})
        extensions.update(
            {
                "role": node.get("role"),
                "required": node.get("required"),
                "purpose": visit.get("purpose"),
                "notes": visit.get("notes", ""),
                "hotelSearchIntent": deepcopy(node.get("hotelSearchIntent", {})),
            }
        )
        result: dict[str, Any] = {
            "id": node["id"],
            "type": "city",
            "name": node["name"],
            "country": node.get("country"),
            "countryCode": source.get("countryCode"),
            "timezone": source.get("timezone"),
            "coordinates": deepcopy(source.get("coordinates")),
            "visit": {
                "arriveOn": visit.get("arriveOn"),
                "departOn": visit.get("departOn"),
                "nights": visit.get("nights"),
            },
            "extensions": extensions,
        }
        if "providerRefs" in source:
            result["providerRefs"] = deepcopy(source["providerRefs"])
        if "ui" in source:
            result["ui"] = deepcopy(source["ui"])
        return result

    @staticmethod
    def _project_stage(stage: dict[str, Any]) -> dict[str, Any]:
        return {
            "id": stage["id"],
            "fromCityNodeId": stage["fromCityNodeId"],
            "toCityNodeId": stage["toCityNodeId"],
            "order": stage.get("orderHint", 0),
            "departureDate": stage.get("departureDate"),
            "label": stage.get("label") or None,
            "required": stage.get("required", False),
            "extensions": {
                "transportIntents": deepcopy(stage.get("transportIntents", []))
            },
        }


draft_graph_projector = DraftGraphProjector()


def _same_city_search(
    current: dict[str, Any],
    previous: dict[str, Any] | None,
) -> bool:
    if previous is None:
        return False
    return (
        current.get("visitIntent") == previous.get("visitIntent")
        and current.get("hotelSearchIntent") == previous.get("hotelSearchIntent")
    )
