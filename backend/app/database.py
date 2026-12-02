import os
from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.engine import Engine, make_url
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

PROJECT_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_DATABASE_PATH = PROJECT_ROOT / "backend" / "data" / "myitaru.sqlite3"


def get_database_url(configured_url: str | None = None) -> str:
    if configured_url:
        return configured_url

    environment_url = os.getenv("DATABASE_URL")
    if environment_url:
        return environment_url

    DEFAULT_DATABASE_PATH.parent.mkdir(parents=True, exist_ok=True)
    return f"sqlite:///{DEFAULT_DATABASE_PATH.as_posix()}"


def create_database_engine(database_url: str | None = None) -> Engine:
    url = get_database_url(database_url)
    parsed_url = make_url(url)
    options: dict[str, object] = {"pool_pre_ping": True}

    if parsed_url.get_backend_name() == "sqlite":
        options["connect_args"] = {"check_same_thread": False}
        if parsed_url.database in (None, "", ":memory:"):
            options["poolclass"] = StaticPool

    return create_engine(url, **options)


def create_session_factory(engine: Engine) -> sessionmaker[Session]:
    return sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
