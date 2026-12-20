from collections.abc import Iterator
from functools import lru_cache

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session

from app.settings import database_url


@lru_cache(maxsize=1)
def get_engine() -> Engine:
    url = database_url()
    options = {"connect_timeout": 5} if url.drivername == "postgresql+psycopg" else {}
    return create_engine(url, pool_pre_ping=True, hide_parameters=True, connect_args=options)


def get_session() -> Iterator[Session]:
    with Session(get_engine()) as session:
        yield session
