from __future__ import annotations

from collections.abc import AsyncIterator, Iterator
from typing import Any
from uuid import UUID

from loguru import logger

from contracts.stream import AssistantDeltaData, GraphUpdatedData, StatusData
from contracts.travel import TravelStreamRequest
from domain.travel_planner.errors import TravelPlannerError
from infrastructure.models.client import GigaChatPlannerClient
from infrastructure.tutu.client import TutuMcpClient
from infrastructure.aviasales.client import AviasalesMcpClient
from services.travel_planner.aviasales import TravelProviders
from services.travel_planner.enrichment import TutuGraphEnricher
from services.travel_planner.graph_projection import draft_graph_projector
from services.travel_planner.schema_validator import travel_schema_validator
from services.travel_planner.workflow import TravelPlannerWorkflow
from services.travel_stream import TravelStreamEvent
from settings.settings import settings


class LangGraphTravelStreamService:
    def __init__(
        self,
        *,
        workflow: TravelPlannerWorkflow,
        enricher: TutuGraphEnricher | TravelProviders | None = None,
    ) -> None:
        self._workflow = workflow
        self._enricher = enricher

    async def stream(
        self,
        request: TravelStreamRequest,
        stream_id: UUID,
    ) -> AsyncIterator[TravelStreamEvent]:
        yield TravelStreamEvent(
            event="status",
            data=StatusData(
                stream_id=stream_id,
                stage="planning",
                message="Строю структуру маршрута",
            ),
        )

        try:
            result = await self._workflow.invoke(
                {"request": request, "stream_id": str(stream_id)}
            )
        except TravelPlannerError as error:
            logger.warning(
                "Travel planner expected failure: code={}, stream_id={}",
                error.code,
                stream_id,
            )
            async for event in self._safe_fallback_events(
                stream_id=stream_id,
                graph=request.current_graph,
                message=(
                    "Сервис планирования временно недоступен. "
                    "Текущий маршрут оставлен без изменений."
                ),
            ):
                yield event
            return

        if result.get("repair_attempts", 0):
            yield TravelStreamEvent(
                event="status",
                data=StatusData(
                    stream_id=stream_id,
                    stage="repaired",
                    message="Исправил структуру маршрута после проверки",
                ),
            )

        assistant_message = result.get("assistant_message") or (
            "Маршрут оставлен без изменений."
        )
        for chunk in _split_text(assistant_message):
            yield TravelStreamEvent(
                event="assistant.delta",
                data=AssistantDeltaData(stream_id=stream_id, delta=chunk),
            )

        final_draft = result.get("final_draft")
        if final_draft is None:
            graph = request.current_graph
        else:
            yield TravelStreamEvent(
                event="status",
                data=StatusData(
                    stream_id=stream_id,
                    stage="graph_update",
                    message="Обновляю граф",
                ),
            )
            base_graph = draft_graph_projector.project(
                draft=final_draft,
                source_graph=request.current_graph,
                stream_id=stream_id,
                source_message=request.chat_history[-1].content,
            )
            graph = base_graph
            if self._enricher is not None:
                yield TravelStreamEvent(
                    event="status",
                    data=StatusData(
                        stream_id=stream_id,
                        stage="provider_search",
                        message="Ищу билеты и отели на Tutu",
                    ),
                )
                graph = await self._enricher.enrich(graph)
            graph_issues = travel_schema_validator.validate_graph(graph)
            if graph_issues:
                logger.error(
                    "Projected graph validation failed: stream_id={}, errors={}",
                    stream_id,
                    [
                        {
                            "code": issue.code,
                            "path": issue.path,
                            "message": issue.message,
                        }
                        for issue in graph_issues[:20]
                    ],
                )
                base_graph_issues = travel_schema_validator.validate_graph(base_graph)
                if graph is not base_graph and not base_graph_issues:
                    logger.warning(
                        "Tutu enrichment rejected; preserving base graph: stream_id={}",
                        stream_id,
                    )
                    base_graph["meta"]["warnings"].append(
                        {
                            "code": "tutu_enrichment_invalid",
                            "message": (
                                "Предложения Tutu не прошли проверку, "
                                "но маршрут был сохранён."
                            ),
                            "entityId": None,
                            "severity": "warning",
                        }
                    )
                    graph = base_graph
                else:
                    graph = request.current_graph

        yield TravelStreamEvent(
            event="graph.updated",
            data=GraphUpdatedData(stream_id=stream_id, graph=graph),
        )

    @staticmethod
    async def _safe_fallback_events(
        *,
        stream_id: UUID,
        graph: dict[str, Any],
        message: str,
    ) -> AsyncIterator[TravelStreamEvent]:
        yield TravelStreamEvent(
            event="assistant.delta",
            data=AssistantDeltaData(stream_id=stream_id, delta=message),
        )
        yield TravelStreamEvent(
            event="graph.updated",
            data=GraphUpdatedData(stream_id=stream_id, graph=graph),
        )


def _split_text(value: str, *, chunk_size: int = 180) -> Iterator[str]:
    remaining = value.strip()
    while len(remaining) > chunk_size:
        split_at = remaining.rfind(" ", 0, chunk_size + 1)
        if split_at <= 0:
            split_at = chunk_size
        yield remaining[:split_at] + " "
        remaining = remaining[split_at:].lstrip()
    if remaining:
        yield remaining


gigachat_planner_client = GigaChatPlannerClient(settings)
tutu_mcp_client = TutuMcpClient(
    url=settings.TUTU_MCP_URL,
    timeout_seconds=settings.TUTU_MCP_TIMEOUT_SECONDS,
    verify_ssl=settings.TUTU_MCP_VERIFY_SSL,
)
tutu_graph_enricher = TutuGraphEnricher(
    client=tutu_mcp_client,
    offers_per_search=settings.TUTU_MCP_OFFERS_PER_SEARCH,
)
aviasales_client = (
    AviasalesMcpClient(settings.AVIASALES_MCP_URL, settings.AVIASALES_MCP_AUTH_TOKEN, settings.AVIASALES_MCP_TIMEOUT_SECONDS)
    if settings.AVIASALES_MCP_URL and settings.AVIASALES_MCP_AUTH_TOKEN else None
)
travel_providers = TravelProviders(tutu_graph_enricher, aviasales_client)
travel_planner_workflow = TravelPlannerWorkflow(
    client=gigachat_planner_client,
    schema_validator=travel_schema_validator,
)
langgraph_travel_stream_service = LangGraphTravelStreamService(
    workflow=travel_planner_workflow,
    enricher=travel_providers if settings.TUTU_MCP_ENABLED else None,
)
