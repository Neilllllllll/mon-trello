"""Configuration explicite, sans lecture automatique de fichier .env."""

import os

from sqlalchemy.engine import URL, make_url
from sqlalchemy.exc import ArgumentError


class ConfigurationError(RuntimeError):
    pass


def database_url() -> URL:
    raw_url = os.getenv("DATABASE_URL")
    if not raw_url or not raw_url.strip():
        raise ConfigurationError("Configuration de base de données incomplète.")
    try:
        url = make_url(raw_url, keep_blank_values=True)
        if url.drivername in {"postgres", "postgresql"}:
            url = url.set(drivername="postgresql+psycopg")
        if url.drivername not in {"postgresql+psycopg", "sqlite", "sqlite+pysqlite"}:
            raise ValueError
        if url.port is not None and not 1 <= url.port <= 65535:
            raise ValueError
        if url.drivername == "postgresql+psycopg":
            if not all((url.username, url.password, url.host, url.database)):
                raise ValueError
        elif any((url.username, url.password, url.host, url.port)):
            raise ValueError
        return url
    except (ArgumentError, ValueError, TypeError):
        raise ConfigurationError("Configuration de base de données invalide.") from None
