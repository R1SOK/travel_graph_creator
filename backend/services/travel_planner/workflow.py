from __future__ import annotations

from typing import Any, Literal
import re

from langgraph.graph import END, START, StateGraph

from domain.travel_planner.models import PlannerTurn, ValidationIssue
from domain.travel_planner.semantic_validation import validate_travel_draft_semantics
from infrastructure.gigachat.client import GigaChatPlannerClient
from services.travel_planner.draft_hydrator import hydrate_llm_draft, strip_draft_for_llm
from services.travel_planner.graph_projection import extract_planning_draft
from services.travel_planner.manual_edits import apply_manual_draft_edits
from services.travel_planner.schema_validator import TravelSchemaValidator
from services.travel_planner.state import PlannerState


RouteAfterValidation = Literal["semantic", "repair", "fallback"]


class TravelPlannerWorkflow:
    def __init__(
        self,
        *,
        client: GigaChatPlannerClient,
        schema_validator: TravelSchemaValidator,
    ) -> None:
        self._client = client
        self._schema_validator = schema_validator
        self.graph = self._build_graph()

    async def invoke(self, state: PlannerState) -> PlannerState:
        return await self.graph.ainvoke(state)

    def _build_graph(self):
        builder = StateGraph(PlannerState)
        builder.add_node("hydrate_context", self._hydrate_context)
        builder.add_node("plan_draft", self._plan_draft)
        builder.add_node("hydrate_draft", self._hydrate_draft)
        builder.add_node("validate_structure", self._validate_structure)
        builder.add_node("validate_semantics", self._validate_semantics)
        builder.add_node("repair_draft", self._repair_draft)
        builder.add_node("accept_result", self._accept_result)
        builder.add_node("fallback_result", self._fallback_result)

        builder.add_edge(START, "hydrate_context")
        builder.add_edge("hydrate_context", "plan_draft")
        builder.add_edge("plan_draft", "hydrate_draft")
        builder.add_edge("hydrate_draft", "validate_structure")
        builder.add_conditional_edges(
            "validate_structure",
            self._route_after_structure,
            {
                "semantic": "validate_semantics",
                "repair": "repair_draft",
                "fallback": "fallback_result",
            },
        )
        builder.add_conditional_edges(
            "validate_semantics",
            self._route_after_semantics,
            {
                "accept": "accept_result",
                "repair": "repair_draft",
                "fallback": "fallback_result",
            },
        )
        builder.add_edge("repair_draft", "hydrate_draft")
        builder.add_edge("accept_result", END)
        builder.add_edge("fallback_result", END)
        return builder.compile()

    @staticmethod
    async def _hydrate_context(state: PlannerState) -> dict[str, Any]:
        request = state["request"]
        return {
            "client_request_id": request.client_request_id,
            "user_message": request.chat_history[-1].content,
            "history": request.chat_history,
            "source_graph": request.current_graph,
            "current_draft": extract_planning_draft(request.current_graph),
            "repair_attempts": 0,
            "validation_errors": [],
            "accepted": False,
        }

    async def _plan_draft(self, state: PlannerState) -> dict[str, Any]:
        turn = await self._client.generate_plan(
            history=state["history"],
            current_draft=state.get("current_draft"),
        )
        return {"planner_result": turn.model_dump(by_alias=True)}

    @staticmethod
    def _hydrate_draft(state: PlannerState) -> dict[str, Any]:
        raw = state.get("planner_result")
        if raw is None:
            return {}
        draft = raw.get("draft", {})
        hydrated = hydrate_llm_draft(
            draft, previous_draft=state.get("current_draft"))
        hydrated = apply_manual_draft_edits(hydrated, state.get("source_graph") or {}, state.get("current_draft"))
        message = state.get("user_message", "").lower()
        direct = bool(re.search(r"без\s+пересад|прям(?:ой|ые|ые\s+пере|ых|ыми|ым|ого|ые\s+рейс)", message))
        allow_connections = bool(re.search(r"(?:можно|допустим\w*|разреш\w*)\s+(?:с\s+)?пересад|(?:прям\w*\s+не\s+обязательн)", message))
        if direct or allow_connections:
            for stage in hydrated.get("stages", []):
                for intent in stage.get("transportIntents", []):
                    if intent.get("mode") == "avia":
                        intent["directOnly"] = not allow_connections
        return {"planner_result": {**raw, "draft": hydrated}}

    def _validate_structure(self, state: PlannerState) -> dict[str, Any]:
        raw = state.get("planner_result")
        if raw is None:
            issues = [
                ValidationIssue(
                    code="missing_planner_result",
                    path="$",
                    message="Planner did not return a result",
                )
            ]
        else:
            turn = PlannerTurn.model_validate(raw)
            issues = self._schema_validator.validate_turn(turn)
        return {"validation_errors": [item.model_dump() for item in issues]}

    @staticmethod
    def _validate_semantics(state: PlannerState) -> dict[str, Any]:
        turn = PlannerTurn.model_validate(state["planner_result"])
        issues = validate_travel_draft_semantics(
            turn.draft,
            previous_draft=state.get("current_draft"),
        )
        return {"validation_errors": [item.model_dump() for item in issues]}

    async def _repair_draft(self, state: PlannerState) -> dict[str, Any]:
        messages = [
            ValidationIssue.model_validate(item).as_repair_message()
            for item in state.get("validation_errors", [])[:30]
        ]
        invalid = state.get("planner_result")
        if isinstance(invalid, dict) and isinstance(invalid.get("draft"), dict):
            invalid = {**invalid,
                       "draft": strip_draft_for_llm(invalid["draft"])}
        turn = await self._client.repair_plan(
            history=state["history"],
            current_draft=state.get("current_draft"),
            invalid_result=invalid,
            validation_errors=messages,
        )
        return {
            "planner_result": turn.model_dump(by_alias=True),
            "validation_errors": [],
            "repair_attempts": state.get("repair_attempts", 0) + 1,
        }

    @staticmethod
    def _accept_result(state: PlannerState) -> dict[str, Any]:
        turn = PlannerTurn.model_validate(state["planner_result"])
        valid_ids = _collect_entity_ids(turn.draft)
        changed = list(dict.fromkeys(turn.changed_entity_ids))
        changed = [entity_id for entity_id in changed if entity_id in valid_ids]
        return {
            "final_draft": turn.draft,
            "assistant_message": _normalize_defaults_reply(turn.assistant_message, turn.draft, state.get("current_draft"), state.get("history") or [], state.get("source_graph") or {}),
            "changed_entity_ids": changed,
            "accepted": True,
            "validation_errors": [],
        }

    @staticmethod
    def _fallback_result(state: PlannerState) -> dict[str, Any]:
        current_draft = state.get("current_draft")
        message = (
            "Не смог безопасно обновить маршрут: результат не прошёл проверку. "
            "Предыдущая версия сохранена. Попробуйте сформулировать изменение иначе."
        )
        if current_draft is None:
            message = (
                "Не смог построить корректный маршрут по этому сообщению. "
                "Уточните направление или примерные даты поездки."
            )
        return {
            "final_draft": current_draft,
            "assistant_message": message,
            "changed_entity_ids": [],
            "accepted": False,
        }

    @staticmethod
    def _route_after_structure(state: PlannerState) -> RouteAfterValidation:
        if not state.get("validation_errors"):
            return "semantic"
        if state.get("repair_attempts", 0) < 2:
            return "repair"
        return "fallback"

    @staticmethod
    def _route_after_semantics(
        state: PlannerState,
    ) -> Literal["accept", "repair", "fallback"]:
        if not state.get("validation_errors"):
            return "accept"
        if state.get("repair_attempts", 0) < 2:
            return "repair"
        return "fallback"


def _normalize_defaults_reply(message: str, draft: dict[str, Any], previous: dict[str, Any] | None, history: list[Any], source_graph: dict[str, Any] | None = None) -> str:
    """Keep the assistant's clarification consistent with an already known departure city."""
    origin = next((node for node in draft.get('nodes', []) if isinstance(node, dict) and node.get('role') == 'origin'), None)
    user_text = ' '.join(str(getattr(item, 'content', '')) for item in history if getattr(item, 'role', None) == 'user')
    explicit_origin = bool(re.search(r'(?<!\w)из\s+[а-яёa-z]', user_text, re.I))
    edits = ((source_graph or {}).get('extensions') or {}).get('manualEdits') or {}
    removed_moscow = any(str(item.get('name') or '').strip().casefold() == 'москва' for item in edits.get('deletedCities', []) if isinstance(item, dict))
    assumed = not origin and not explicit_origin and not removed_moscow
    origin_name = str(origin.get('name') or '') if origin else ('Москва' if assumed else '')
    if not origin_name:
        return message
    origin_question = re.compile(r'откуда\s+(?:вы\s+)?(?:вые(?:зжаете|хать)|отправля(?:етесь|ться)|вылета(?:ете|ть)|летите|планируете\s+(?:выехать|лететь|вылететь))', re.I)
    sentences = re.split(r'(?<=[.!?])\s+|\n+', message)
    result = []
    for sentence in sentences:
        if not origin_question.search(sentence) or re.search(r'аэропорт|вокзал', sentence, re.I):
            result.append(sentence)
            continue
        if re.search(r'дат|когда|месяц|сезон|период|числ', sentence, re.I):
            result.append('[ВОПРОС] Какие даты или период поездки вам подходят?')
        has_destination = any(isinstance(node, dict) and node.get('role') in ('destination', 'optional', 'stopover') for node in draft.get('nodes', []))
        if not has_destination and re.search(r'(?<!от)куда|направлен|стран|город назначения', sentence, re.I):
            result.append('[ВОПРОС] Какое направление вам интересно?')
    message = '\n'.join(part for part in result if part.strip()).strip()
    travellers = draft.get('travellers') or {}
    if not previous and origin_name.casefold() == 'москва':
        facts = []
        if not re.search(r'москв', message, re.I):
            facts.append('отправление — Москва')
        if travellers.get('adults') == 1 and not travellers.get('children') and not travellers.get('infants') and not re.search(r'1\s*(?:чел|путешественник|взросл)|один\s+(?:человек|путешественник|взросл)', message, re.I):
            facts.append('1 путешественник')
        if facts:
            message = ('По умолчанию: ' + ', '.join(facts) + '.\n\n' + message).strip()
    return message or 'Укажите направление или даты поездки.'


def _collect_entity_ids(draft: dict[str, Any]) -> set[str]:
    ids: set[str] = set()
    for node in draft.get("nodes", []):
        if isinstance(node, dict) and isinstance(node.get("id"), str):
            ids.add(node["id"])
    for stage in draft.get("stages", []):
        if not isinstance(stage, dict):
            continue
        if isinstance(stage.get("id"), str):
            ids.add(stage["id"])
        for intent in stage.get("transportIntents", []):
            if isinstance(intent, dict) and isinstance(intent.get("id"), str):
                ids.add(intent["id"])
    for group in draft.get("routeChoiceGroups", []):
        if not isinstance(group, dict):
            continue
        if isinstance(group.get("id"), str):
            ids.add(group["id"])
        for option in group.get("options", []):
            if isinstance(option, dict) and isinstance(option.get("id"), str):
                ids.add(option["id"])
    return ids
