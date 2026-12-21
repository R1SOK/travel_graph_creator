import asyncio
from collections.abc import AsyncIterable
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field
from typing import Any, Literal
from fastapi.sse import EventSourceResponse, ServerSentEvent
from loguru import logger

from contracts.stream import (
    StreamCompletedData,
    StreamErrorData,
    StreamStartedData,
)
from contracts.travel import TravelStreamRequest
from contracts.vibe import Ideas, Places, VibeRequest
from domain.travel_planner.active_route import resolve_route
from domain.travel_planner.errors import TravelPlannerError
from presentations.dependencies import TravelStreamServiceDep
from services.travel_planner.activity_photos import Photo, activity_photo


router = APIRouter(
    prefix="/v1/travel",
    tags=["travel"],
)


@router.get("/activity-photo")
async def get_activity_photo(
    city: str = Query(min_length=1, max_length=120),
    place: str = Query(min_length=1, max_length=120),
    theme: str = Query(default="town", max_length=32),
) -> Photo | None:
    from settings.settings import settings

    chooser = None
    if settings.ACTIVITY_PHOTO_VISION and settings.MODEL_PROVIDER == "gigachat" and settings.MODEL_CREDENTIALS:
        from services.travel_planner.service import gigachat_planner_client
        chooser = gigachat_planner_client.choose_photo
    return await activity_photo(city, place, theme, chooser)


@router.post("/vibe")
async def vibe(payload: VibeRequest) -> Ideas | Places:
    from services.travel_planner.service import gigachat_planner_client
    from services.travel_planner.vibe import recommend

    try:
        return await recommend(payload, gigachat_planner_client)
    except TravelPlannerError as error:
        logger.warning("Vibe request failed: {}", error.code)
        raise HTTPException(status_code=503, detail="Подборка временно недоступна") from None


class EnrichRequest(BaseModel):
    graph: dict[str, Any]
    kind: Literal["transport", "hotels"]
    city_id: str | None = None
    hotel_page: int = Field(default=1, ge=1, le=100)


class CheckoutRequest(BaseModel):
    checkout_ref: dict[str, Any] = Field(min_length=1, max_length=80)


@router.post("/checkout-link")
async def checkout_link(payload: CheckoutRequest) -> dict[str, Any]:
    from infrastructure.tutu.client import TutuMcpError
    from services.travel_planner.checkout import build_checkout_link
    from services.travel_planner.service import tutu_mcp_client
    from settings.settings import settings

    if not settings.TUTU_MCP_ENABLED:
        raise HTTPException(status_code=503, detail="Переходы на Туту отключены")
    try:
        return await build_checkout_link(tutu_mcp_client, payload.checkout_ref)
    except (TutuMcpError, ValueError, TypeError):
        raise HTTPException(status_code=502, detail="Не удалось получить ссылку Туту") from None


class CheckoutEvent(BaseModel):
    event: Literal["open", "ready", "redirect", "return", "edit", "mark", "unmark", "skip"]
    product: Literal["hotel", "transport"] | None = None
    destination: Literal["offer", "hotel", "search", "schedule", "seats"] | None = None
    selected: int | None = Field(default=None, ge=0)
    direct: int | None = Field(default=None, ge=0)
    search_only: int | None = Field(default=None, ge=0)
    unavailable: int | None = Field(default=None, ge=0)


@router.post("/checkout-events", status_code=204)
async def checkout_event(payload: CheckoutEvent) -> None:
    logger.info("checkout {}", payload.model_dump(exclude_none=True))


@router.post("/enrich")
async def enrich_graph(payload: EnrichRequest) -> dict[str, Any]:
    from services.travel_planner.service import travel_providers
    from services.travel_planner.schema_validator import travel_schema_validator
    from settings.settings import settings

    if not settings.TUTU_MCP_ENABLED:
        raise HTTPException(status_code=503, detail="Поиск Tutu отключён")
    if travel_schema_validator.validate_graph(payload.graph):
        raise HTTPException(status_code=422, detail="Некорректный маршрут")
    stages, active_city_ids, pending_route = resolve_route(payload.graph)
    if pending_route:
        raise HTTPException(status_code=409, detail="Сначала выберите ветку маршрута")
    selections = payload.graph.get("selections", {}).get("transport", [])
    complete = bool(stages) and all(
        any(choice.get("stageId") == stage.get("id") and any(
            edge.get("id") == choice.get("edgeId") and edge.get("stageId") == stage.get("id")
            and any(option.get("id") == choice.get("optionId") for option in edge.get("options", []))
            for edge in payload.graph.get("edges", [])
        ) for choice in selections)
        for stage in stages
    )
    if payload.kind == "hotels" and not payload.city_id and not complete:
        raise HTTPException(status_code=409, detail="Сначала выберите транспорт на каждом этапе")
    if payload.kind == "hotels" and payload.city_id:
        city = next((node for node in payload.graph.get("nodes", []) if node.get("type") == "city" and node.get("id") == payload.city_id), None)
        if not city:
            raise HTTPException(status_code=404, detail="Город не найден")
        if payload.city_id not in active_city_ids:
            raise HTTPException(status_code=409, detail="Город вне выбранной ветки маршрута")
        visit = city.get("visit") or {}
        if not visit.get("arriveOn") or not visit.get("departOn") or not visit.get("nights"):
            raise HTTPException(status_code=422, detail="Укажите даты проживания")
    result = await travel_providers.enrich(payload.graph, hotels=payload.kind == "hotels", city_id=payload.city_id, hotel_page=payload.hotel_page)
    if travel_schema_validator.validate_graph(result):
        raise HTTPException(status_code=502, detail="Результат поиска не прошёл проверку")
    return result


@router.post(
    "/stream",
    response_class=EventSourceResponse,
)
async def travel_stream(
    payload: TravelStreamRequest,
    service: TravelStreamServiceDep,
) -> AsyncIterable[ServerSentEvent]:
    stream_id = uuid4()
    sequence = 0

    def make_event(
        *,
        event: str,
        data: object,
    ) -> ServerSentEvent:
        nonlocal sequence

        sequence += 1

        return ServerSentEvent(
            event=event,
            id=f"{stream_id}:{sequence}",
            data=data,
        )

    yield make_event(
        event="stream.started",
        data=StreamStartedData(
            stream_id=stream_id,
            client_request_id=payload.client_request_id,
        ),
    )

    try:
        async for service_event in service.stream(
            request=payload,
            stream_id=stream_id,
        ):
            yield make_event(
                event=service_event.event,
                data=service_event.data,
            )

        yield make_event(
            event="stream.completed",
            data=StreamCompletedData(
                stream_id=stream_id,
            ),
        )

    except asyncio.CancelledError:
        # Клиент закрыл соединение / отменил fetch.
        raise

    except Exception:
        logger.exception(
            "Travel stream failed",
            extra={
                "stream_id": str(stream_id),
                "client_request_id": payload.client_request_id,
            },
        )

        yield make_event(
            event="stream.error",
            data=StreamErrorData(
                stream_id=stream_id,
                code="internal_error",
                message="Failed to process travel request",
                retryable=True,
            ),
        )
