from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import router
from app.config import get_settings
from app.storage import init_storage


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_storage()
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title="NyayaSetu", version="0.2.0", lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_allowed,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.include_router(router)
    return app


app = create_app()
