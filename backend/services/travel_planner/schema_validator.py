from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator, FormatChecker

from domain.travel_planner.models import PlannerTurn, ValidationIssue


CONTRACTS_DIR = Path(__file__).resolve().parents[2] / "contracts"
DRAFT_SCHEMA_PATH = CONTRACTS_DIR / "travel-graph-draft.schema.json"
LLM_DRAFT_SCHEMA_PATH = CONTRACTS_DIR / "travel-graph-draft-llm.schema.json"
GRAPH_SCHEMA_PATH = CONTRACTS_DIR / "travel-graph.schema.json"


def _load_json(path: Path) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as source:
        value = json.load(source)
    if not isinstance(value, dict):
        raise ValueError(f"Schema must be an object: {path}")
    return value


@lru_cache(maxsize=1)
def load_draft_schema() -> dict[str, Any]:
    schema = _load_json(DRAFT_SCHEMA_PATH)
    Draft202012Validator.check_schema(schema)
    return schema


@lru_cache(maxsize=1)
def load_llm_draft_schema() -> dict[str, Any]:
    schema = _load_json(LLM_DRAFT_SCHEMA_PATH)
    Draft202012Validator.check_schema(schema)
    return schema


@lru_cache(maxsize=1)
def load_graph_schema() -> dict[str, Any]:
    schema = _load_json(GRAPH_SCHEMA_PATH)
    Draft202012Validator.check_schema(schema)
    return schema


def _json_path(parts: Any, *, prefix: str = "$.draft") -> str:
    path = prefix
    for part in parts:
        if isinstance(part, int):
            path += f"[{part}]"
        else:
            path += f".{part}"
    return path


class TravelSchemaValidator:
    def __init__(self) -> None:
        self._draft_validator = Draft202012Validator(
            load_draft_schema(),
            format_checker=FormatChecker(),
        )
        self._graph_validator = Draft202012Validator(
            load_graph_schema(),
            format_checker=FormatChecker(),
        )

    def validate_turn(self, turn: PlannerTurn) -> list[ValidationIssue]:
        errors = sorted(
            self._draft_validator.iter_errors(turn.draft),
            key=lambda error: list(error.absolute_path),
        )
        return [
            ValidationIssue(
                code=f"schema_{error.validator}",
                path=_json_path(error.absolute_path),
                message=error.message,
            )
            for error in errors
        ]

    def validate_graph(self, graph: dict[str, Any]) -> list[ValidationIssue]:
        errors = sorted(
            self._graph_validator.iter_errors(graph),
            key=lambda error: list(error.absolute_path),
        )
        return [
            ValidationIssue(
                code=f"graph_schema_{error.validator}",
                path=_json_path(error.absolute_path, prefix="$.graph"),
                message=error.message,
                repairable=False,
            )
            for error in errors
        ]


travel_schema_validator = TravelSchemaValidator()
