from typing import Any
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.sql import func
from presentations.dependencies import SessionDep
from persistent.travel_chat import TravelChat

router = APIRouter(prefix="/v1/chats", tags=["chats"])

class ChatSnapshot(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    messages: list[dict[str, Any]] = Field(max_length=1000)
    graph: dict[str, Any] | None = None

@router.get("")
async def list_chats(session: SessionDep):
    rows = (await session.scalars(select(TravelChat).order_by(TravelChat.updated_at.desc()))).all()
    return [{"id": row.id, "title": row.title, "messages": row.messages, "graph": row.graph} for row in rows]

@router.put("/{chat_id}")
async def save_chat(chat_id: str, chat: ChatSnapshot, session: SessionDep):
    if not chat_id or len(chat_id) > 160:
        raise HTTPException(status_code=422, detail="Invalid chat id")
    values = chat.model_dump()
    stmt = insert(TravelChat).values(id=chat_id, **values)
    await session.execute(stmt.on_conflict_do_update(index_elements=[TravelChat.id], set_={**values, "updated_at": func.now()}))
    await session.commit()
    return {"id": chat_id}

@router.delete("/{chat_id}", status_code=204)
async def delete_chat(chat_id: str, session: SessionDep):
    await session.execute(delete(TravelChat).where(TravelChat.id == chat_id))
    await session.commit()
