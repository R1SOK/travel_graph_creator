from __future__ import annotations

from copy import deepcopy
from functools import lru_cache
from typing import Any

from services.travel_planner.schema_validator import load_llm_draft_schema


@lru_cache(maxsize=1)
def build_planner_response_schema() -> dict[str, Any]:
    draft_schema = deepcopy(load_llm_draft_schema())
    draft_schema.pop("$schema", None)
    draft_schema.pop("$id", None)

    return {
        "type": "object",
        "additionalProperties": False,
        "required": [
            "action",
            "assistantMessage",
            "draft",
            "changedEntityIds",
        ],
        "properties": {
            "action": {
                "type": "string",
                "enum": ["create", "modify", "clarify", "explain"],
            },
            "assistantMessage": {
                "type": "string",
                "minLength": 1,
                "maxLength": 2_000,
                "description": (
                    "Короткий ответ пользователю без внутренних рассуждений."
                ),
            },
            "draft": draft_schema,
            "changedEntityIds": {
                "type": "array",
                "maxItems": 200,
                "items": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 160,
                    "pattern": "^[A-Za-z0-9._:-]+$",
                },
            },
        },
    }
