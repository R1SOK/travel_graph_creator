from copy import deepcopy

from domain.travel_planner.models import PlannerTurn
from domain.travel_planner.semantic_validation import validate_travel_draft_semantics
from services.travel_planner.schema_validator import TravelSchemaValidator
from tests.factories import make_valid_draft


def make_turn(draft):
    return PlannerTurn.model_validate(
        {
            "action": "create",
            "assistantMessage": "Готово",
            "draft": draft,
            "changedEntityIds": ["city_samara", "city_phuket"],
        }
    )


def test_valid_draft_passes_both_validation_layers():
    draft = make_valid_draft()

    assert TravelSchemaValidator().validate_turn(make_turn(draft)) == []
    assert validate_travel_draft_semantics(draft) == []


def test_schema_rejects_additional_property():
    draft = make_valid_draft()
    draft["unexpected"] = True

    issues = TravelSchemaValidator().validate_turn(make_turn(draft))

    assert any(issue.code == "schema_additionalProperties" for issue in issues)


def test_semantics_rejects_missing_reference_and_provider_field():
    draft = make_valid_draft()
    draft["stages"][0]["toCityNodeId"] = "city_missing"
    draft["nodes"][0]["providerRefs"] = {"secret": "not-allowed"}

    issues = validate_travel_draft_semantics(draft)
    codes = {issue.code for issue in issues}

    assert "missing_stage_target" in codes
    assert "forbidden_provider_field" in codes


def test_semantics_requires_stable_city_id():
    previous = make_valid_draft()
    draft = deepcopy(previous)
    draft["nodes"][1]["id"] = "city_phuket_new"
    draft["stages"][0]["toCityNodeId"] = "city_phuket_new"
    draft["stages"][1]["fromCityNodeId"] = "city_phuket_new"

    issues = validate_travel_draft_semantics(draft, previous_draft=previous)

    assert any(issue.code == "unstable_city_id" for issue in issues)


def test_semantics_requires_unresolved_for_unknown_child_age():
    draft = make_valid_draft()
    draft["travellers"]["children"] = 1

    issues = validate_travel_draft_semantics(draft)

    assert any(
        issue.code == "unreported_missing_passenger_ages" for issue in issues
    )
