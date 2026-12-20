"""Attend la disponibilité de la base avant l'exécution des migrations."""

import sys
from collections.abc import Callable
from time import monotonic, sleep

from sqlalchemy import Engine, text
from sqlalchemy.exc import InterfaceError, OperationalError, SQLAlchemyError, TimeoutError

from app.database import get_engine
from app.settings import ConfigurationError


def wait_for_database(
    *,
    timeout: float = 60.0,
    retry_interval: float = 2.0,
    engine: Engine | None = None,
    clock: Callable[[], float] = monotonic,
    sleep: Callable[[float], None] = sleep,
) -> bool:
    engine = get_engine() if engine is None else engine
    deadline = clock() + timeout
    while clock() < deadline:
        try:
            with engine.connect() as connection:
                connection.execute(text("SELECT 1"))
            return True
        except (OperationalError, InterfaceError, TimeoutError):
            remaining = deadline - clock()
            if remaining > 0:
                sleep(min(retry_interval, remaining))
    return False


def main() -> int:
    try:
        ready = wait_for_database()
    except ConfigurationError:
        print("Configuration de base de données invalide.", file=sys.stderr)
        return 1
    except SQLAlchemyError:
        print("Base de données indisponible.", file=sys.stderr)
        return 1
    if not ready:
        print("Base de données indisponible après le délai d'attente.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
