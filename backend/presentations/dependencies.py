from __future__ import annotations

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from infrastructure.postgres.connection import get_db

from services.travel_stream import (
    TravelStreamService,
    mock_travel_stream_service,
)

SessionDep = Annotated[AsyncSession, Depends(get_db)]


def get_travel_stream_service() -> TravelStreamService:
    return mock_travel_stream_service


TravelStreamServiceDep = Annotated[
    TravelStreamService,
    Depends(get_travel_stream_service),
]
