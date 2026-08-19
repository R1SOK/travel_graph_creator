from uuid import UUID

from services.travel_planner.graph_projection import (
    draft_graph_projector,
    extract_planning_draft,
)
from services.travel_planner.schema_validator import TravelSchemaValidator
from tests.factories import make_valid_draft


def test_projected_graph_matches_full_schema_and_embeds_draft():
    draft = make_valid_draft()

    graph = draft_graph_projector.project(
        draft=draft,
        source_graph={},
        stream_id=UUID("12345678-1234-5678-1234-567812345678"),
    )

    assert TravelSchemaValidator().validate_graph(graph) == []
    assert extract_planning_draft(graph) == draft
    assert graph["edges"] == []
    assert graph["currency"] == "RUB"


def test_projection_preserves_matching_provider_edge():
    draft = make_valid_draft()
    first_graph = draft_graph_projector.project(
        draft=draft,
        source_graph={},
        stream_id=UUID("12345678-1234-5678-1234-567812345678"),
    )
    first_graph["edges"] = [
        {
            "id": "edge_offer",
            "type": "transport",
            "stageId": "stage_samara_phuket",
            "fromNodeId": "city_samara",
            "toNodeId": "city_phuket",
            "mode": "avia",
            "displayLimit": 3,
            "availability": "unknown",
            "options": [],
        }
    ]

    projected = draft_graph_projector.project(
        draft=draft,
        source_graph=first_graph,
        stream_id=UUID("12345678-1234-5678-1234-567812345678"),
    )

    assert projected["edges"] == first_graph["edges"]
    assert TravelSchemaValidator().validate_graph(projected) == []


def test_projection_drops_offer_when_stage_search_changes():
    draft = make_valid_draft()
    source_graph = draft_graph_projector.project(
        draft=draft,
        source_graph={},
        stream_id=UUID("12345678-1234-5678-1234-567812345678"),
    )
    source_graph["edges"] = [
        {
            "id": "edge_offer",
            "type": "transport",
            "stageId": "stage_samara_phuket",
            "fromNodeId": "city_samara",
            "toNodeId": "city_phuket",
            "mode": "avia",
            "displayLimit": 3,
            "availability": "unknown",
            "options": [],
        }
    ]
    changed = make_valid_draft()
    changed["stages"][0]["departureDate"] = "2026-09-02"

    projected = draft_graph_projector.project(
        draft=changed,
        source_graph=source_graph,
        stream_id=UUID("12345678-1234-5678-1234-567812345678"),
    )

    assert projected["edges"] == []
