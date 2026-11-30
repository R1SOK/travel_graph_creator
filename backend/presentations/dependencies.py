from __future__ import annotations

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from infrastructure.postgres.connection import get_db

from services.travel_stream import (
    TravelStreamService,
    mock_travel_stream_service,
)
from services.travel_planner.service import langgraph_travel_stream_service
from settings.settings import settings

SessionDep = Annotated[AsyncSession, Depends(get_db)]


def get_travel_stream_service() -> TravelStreamService:
    if settings.TRAVEL_STREAM_USE_MOCKS:
        return mock_travel_stream_service
    return langgraph_travel_stream_service


TravelStreamServiceDep = Annotated[
    TravelStreamService,
    Depends(get_travel_stream_service),
]
