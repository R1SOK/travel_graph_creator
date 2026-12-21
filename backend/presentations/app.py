from __future__ import annotations

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from settings.settings import settings
from infrastructure.postgres.connection import init_db, dispose_db
from presentations.routers.system import router as system_router
from presentations.routers.travel import router as travel_router
from presentations.routers.chats import router as chats_router


def create_app() -> FastAPI:
    app = FastAPI(
        root_path=settings.ROOT_PATH,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(system_router)
    app.include_router(travel_router)
    app.include_router(chats_router)

    @app.on_event("startup")
    async def _startup():
        await init_db()

    @app.on_event("shutdown")
    async def _shutdown():
        from services.travel_planner.service import gigachat_planner_client

        await gigachat_planner_client.finish_photo_cleanup()
        await dispose_db()

    return app
