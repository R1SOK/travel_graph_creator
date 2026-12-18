import asyncio
import os
from uuid import uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from infrastructure.postgres import connection
from presentations.routers.chats import router


@pytest.mark.asyncio
async def test_chat_revision_migration_and_concurrent_writes(monkeypatch):
    dsn = os.getenv("TEST_CHATS_POSTGRES_DSN")
    if not dsn:
        pytest.skip("Set TEST_CHATS_POSTGRES_DSN to run the PostgreSQL integration test")

    schema = f"chat_revision_test_{uuid4().hex}"
    engine = create_async_engine(dsn, connect_args={"server_settings": {"search_path": schema}})
    try:
        async with engine.begin() as conn:
            await conn.execute(text(f"CREATE SCHEMA {schema}"))
            await conn.execute(text("""
                CREATE TABLE travel_chats (
                    id varchar(160) PRIMARY KEY,
                    title text NOT NULL,
                    messages jsonb NOT NULL,
                    graph jsonb,
                    updated_at timestamptz NOT NULL DEFAULT now()
                )
            """))
            await conn.execute(text("INSERT INTO travel_chats (id, title, messages) VALUES ('old', 'Existing', '[]')"))
        monkeypatch.setattr(connection, "engine", engine)
        await connection.init_db()
        await connection.init_db()

        sessions = async_sessionmaker(engine)

        async def test_session():
            async with sessions() as session:
                yield session

        app = FastAPI()
        app.include_router(router)
        app.dependency_overrides[connection.get_db] = test_session
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            listing = "/v1/chats"
            trip = f"{listing}/old"
            assert (await client.get(listing)).json()[0]["revision"] == 1

            def body(title, revision=None):
                return {"title": title, "messages": [], "revision": revision}

            # An old client without a revision may create a trip, but may not overwrite it.
            assert (await client.put(trip, json=body("Old client"))).status_code == 409
            first, second = await asyncio.gather(
                client.put(trip, json=body("Tab A", 1)),
                client.put(trip, json=body("Tab B", 1)),
            )
            assert sorted([first.status_code, second.status_code]) == [200, 409]
            winner = (await client.get(listing)).json()[0]
            assert winner["revision"] == 2
            assert winner["title"] == ("Tab A" if first.status_code == 200 else "Tab B")
            assert (await client.delete(trip, params={"revision": 1})).status_code == 409
            assert (await client.delete(trip, params={"revision": 2})).status_code == 204
            assert (await client.put(trip, json=body("Stale after deletion", 2))).status_code == 409
            assert (await client.get(listing)).json() == []

            created = await client.put(f"{listing}/copy", json=body("Copy"))
            assert created.json() == {"id": "copy", "revision": 1}
    finally:
        async with engine.begin() as conn:
            await conn.execute(text(f"DROP SCHEMA IF EXISTS {schema} CASCADE"))
        await engine.dispose()
