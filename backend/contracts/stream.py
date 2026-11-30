from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel


SSE_PROTOCOL_VERSION = "1"


class StreamStartedData(BaseModel):
    stream_id: UUID
    protocol_version: str = SSE_PROTOCOL_VERSION
    client_request_id: str | None = None


class StatusData(BaseModel):
    stream_id: UUID
    stage: str
    message: str


class AssistantDeltaData(BaseModel):
    stream_id: UUID
    delta: str


class GraphUpdatedData(BaseModel):
    stream_id: UUID
    mode: Literal["replace"] = "replace"
    graph: dict[str, Any]


class StreamCompletedData(BaseModel):
    stream_id: UUID
    finish_reason: Literal["stop"] = "stop"


class StreamErrorData(BaseModel):
    stream_id: UUID
    code: str
    message: str
    retryable: bool = False
