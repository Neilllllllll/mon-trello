from pathlib import Path

from alembic.config import Config
from sqlalchemy import create_engine, inspect

from alembic import command
from app.database import get_engine


def test_initial_migration_creates_and_removes_schema(tmp_path, monkeypatch):
    url = f"sqlite:///{tmp_path / 'migration.db'}"
    monkeypatch.setenv("DATABASE_URL", url)
    get_engine.cache_clear()
    config = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    try:
        command.upgrade(config, "head")
        engine = create_engine(url)
        inspector = inspect(engine)
        assert {"boards", "columns", "cards"} <= set(inspector.get_table_names())
        assert inspector.get_foreign_keys("cards")[0]["referred_table"] == "columns"
        assert {"labels", "checklist", "due_date"} <= {
            column["name"] for column in inspector.get_columns("cards")
        }
        engine.dispose()
        command.downgrade(config, "base")
        engine = create_engine(url)
        assert not {"boards", "columns", "cards"} & set(inspect(engine).get_table_names())
        engine.dispose()
    finally:
        get_engine().dispose()
        get_engine.cache_clear()
