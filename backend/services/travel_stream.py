import asyncio
from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Any, Protocol
from uuid import UUID

from pydantic import BaseModel

from contracts.stream import (
    AssistantDeltaData,
    GraphUpdatedData,
    StatusData,
)
from contracts.travel import TravelStreamRequest
from settings.settings import settings


@dataclass(slots=True, frozen=True)
class TravelStreamEvent:
    event: str
    data: BaseModel | dict[str, Any]


class TravelStreamService(Protocol):
    async def stream(
        self,
        request: TravelStreamRequest,
        stream_id: UUID,
    ) -> AsyncIterator[TravelStreamEvent]:
        ...


class MockTravelStreamService:
    """
    Временная реализация orchestration слоя.

    Позже этот класс заменяется реальным сервисом, который:
    - анализирует историю;
    - вызывает LLM;
    - вызывает Tutu MCP / другие источники;
    - строит новый Travel Graph;
    - стримит промежуточный текст.

    HTTP/SSE-контракт при этом меняться не должен.
    """

    def __init__(self, delay_ms: int) -> None:
        self._delay = delay_ms / 1000

    async def stream(
        self,
        request: TravelStreamRequest,
        stream_id: UUID,
    ) -> AsyncIterator[TravelStreamEvent]:
        yield TravelStreamEvent(
            event="status",
            data=StatusData(
                stream_id=stream_id,
                stage="processing",
                message="Обрабатываю запрос",
            ),
        )

        await asyncio.sleep(self._delay)

        chunks = [
            "Это моковый ответ backend. ",
            "SSE-соединение работает, история чата получена. ",
            "Граф пока возвращается без изменений.",
        ]

        for chunk in chunks:
            yield TravelStreamEvent(
                event="assistant.delta",
                data=AssistantDeltaData(
                    stream_id=stream_id,
                    delta=chunk,
                ),
            )

            await asyncio.sleep(self._delay)

        yield TravelStreamEvent(
            event="status",
            data=StatusData(
                stream_id=stream_id,
                stage="graph_update",
                message="Обновляю граф",
            ),
        )

        await asyncio.sleep(self._delay)

        # MOCK:
        # специально НЕ придумываем изменение Travel Graph.
        # Возвращаем ровно тот же объект, который прислал frontend.
        #
        # Когда появится настоящая orchestration logic,
        # здесь будет новый graph.
        yield TravelStreamEvent(
            event="graph.updated",
            data=GraphUpdatedData(
                stream_id=stream_id,
                graph=request.current_graph,
            ),
        )


mock_travel_stream_service = MockTravelStreamService(
    delay_ms=settings.MOCK_STREAM_DELAY_MS,
)
