import asyncio
from collections.abc import AsyncIterable
from uuid import uuid4

from fastapi import APIRouter
from fastapi.sse import EventSourceResponse, ServerSentEvent
from loguru import logger

from contracts.stream import (
    StreamCompletedData,
    StreamErrorData,
    StreamStartedData,
)
from contracts.travel import TravelStreamRequest
from presentations.dependencies import TravelStreamServiceDep


router = APIRouter(
    prefix="/v1/travel",
    tags=["travel"],
)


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
