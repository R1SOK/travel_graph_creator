from typing import Any

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import delete, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.sql import func

from persistent.travel_chat import TravelChat
from presentations.dependencies import SessionDep

router = APIRouter(prefix="/v1/chats", tags=["chats"])


class ChatSnapshot(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    messages: list[dict[str, Any]] = Field(max_length=1000)
    graph: dict[str, Any] | None = None
    revision: int | None = Field(default=None, ge=1)


@router.get("")
async def list_chats(session: SessionDep):
    rows = (await session.scalars(select(TravelChat).order_by(TravelChat.updated_at.desc()))).all()
    return [
        {"id": row.id, "title": row.title, "messages": row.messages, "graph": row.graph, "revision": row.revision}
        for row in rows
    ]


@router.put("/{chat_id}")
async def save_chat(chat_id: str, chat: ChatSnapshot, session: SessionDep):
    if not chat_id or len(chat_id) > 160:
        raise HTTPException(status_code=422, detail="Invalid chat id")
    values = chat.model_dump(exclude={"revision"})
    if chat.revision is None:
        stmt = insert(TravelChat).values(id=chat_id, **values).on_conflict_do_nothing(index_elements=[TravelChat.id])
    else:
        stmt = (
            update(TravelChat)
            .where(TravelChat.id == chat_id, TravelChat.revision == chat.revision)
            .values(**values, revision=TravelChat.revision + 1, updated_at=func.now())
        )
    revision = await session.scalar(stmt.returning(TravelChat.revision))
    if revision is None:
        raise HTTPException(status_code=409, detail="Trip changed in another session")
    await session.commit()
    return {"id": chat_id, "revision": revision}


@router.delete("/{chat_id}", status_code=204)
async def delete_chat(chat_id: str, session: SessionDep, revision: int = Query(ge=1)):
    stmt = delete(TravelChat).where(TravelChat.id == chat_id, TravelChat.revision == revision)
    if await session.scalar(stmt.returning(TravelChat.id)) is None:
        raise HTTPException(status_code=409, detail="Trip changed in another session")
    await session.commit()
