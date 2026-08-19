from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


ChatRole = Literal["user", "assistant"]


class ChatMessage(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str | None = None
    role: ChatRole
    content: str = Field(min_length=1)


class TravelStreamRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    client_request_id: str | None = None

    chat_history: list[ChatMessage]

    # TODO:
    # заменить dict[str, Any] на конкретную Pydantic-модель
    # вашего Travel Graph после окончательной фиксации схемы.
    #
    # Сейчас намеренно не валидируем внутреннюю структуру графа,
    # чтобы frontend мог уже интегрироваться с API независимо
    # от изменений travel-graph.schema.json.
    current_graph: dict[str, Any]
