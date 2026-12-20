import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.database import get_session
from app.main import app
from app.settings import ConfigurationError, database_url


def clear_database_config(monkeypatch):
    for key in ("DATABASE_URL", "DB_HOST", "DB_PORT", "DB_NAME", "DB_USER", "DB_PASSWORD"):
        monkeypatch.delenv(key, raising=False)


@pytest.mark.parametrize("raw_url", [None, "", "   ", "\t\n"])
def test_missing_or_blank_database_url_is_rejected(monkeypatch, raw_url):
    clear_database_config(monkeypatch)
    if raw_url is not None:
        monkeypatch.setenv("DATABASE_URL", raw_url)
    with pytest.raises(ConfigurationError):
        database_url()


def test_legacy_database_variables_do_not_replace_database_url(monkeypatch):
    clear_database_config(monkeypatch)
    for key, value in {
        "DB_HOST": "localhost",
        "DB_USER": "synthetic",
        "DB_NAME": "synthetic_test",
        "DB_PASSWORD": "synthetic-test-only",
        "DB_PORT": "5432",
    }.items():
        monkeypatch.setenv(key, value)
    with pytest.raises(ConfigurationError):
        database_url()


@pytest.mark.parametrize("port", ["not-a-port", "", "-1", "0", "65536"])
def test_invalid_database_url_port_is_rejected(monkeypatch, port):
    clear_database_config(monkeypatch)
    monkeypatch.setenv(
        "DATABASE_URL",
        f"postgresql://synthetic:synthetic-test-only@localhost:{port}/synthetic_test",
    )
    with pytest.raises(ConfigurationError):
        database_url()


def test_database_url_preserves_encoded_password_and_query_parameters(monkeypatch):
    clear_database_config(monkeypatch)
    monkeypatch.setenv(
        "DATABASE_URL",
        "postgresql://synthetic:synthetic%40%3A%2F%23test-only@localhost:5433/synthetic_test"
        "?sslmode=verify-full&sslrootcert=%2Fsynthetic%2Fca.pem"
        "&application_name=&application_name=synthetic-test",
    )
    url = database_url()
    assert url.drivername == "postgresql+psycopg"
    assert url.password == "synthetic@:/#test-only"
    assert url.port == 5433
    assert dict(url.query) == {
        "sslmode": "verify-full",
        "sslrootcert": "/synthetic/ca.pem",
        "application_name": ("", "synthetic-test"),
    }


@pytest.mark.parametrize("driver", ["postgresql", "postgres", "postgresql+psycopg"])
def test_postgresql_url_uses_psycopg_driver(monkeypatch, driver):
    clear_database_config(monkeypatch)
    monkeypatch.setenv(
        "DATABASE_URL", f"{driver}://synthetic:synthetic-test-only@localhost/synthetic_test"
    )
    assert database_url().drivername == "postgresql+psycopg"


@pytest.mark.parametrize("raw_url", ["sqlite://", "sqlite:///:memory:", "sqlite+pysqlite://"])
def test_sqlite_urls_remain_available_for_development(monkeypatch, raw_url):
    clear_database_config(monkeypatch)
    monkeypatch.setenv("DATABASE_URL", raw_url)
    assert database_url().drivername in {"sqlite", "sqlite+pysqlite"}


@pytest.mark.parametrize(
    "raw_url",
    [
        "synthetic-invalid-url",
        "mysql://synthetic:synthetic-test-only@localhost/synthetic_test",
        "postgresql+psycopg2://synthetic:synthetic-test-only@localhost/synthetic_test",
        "postgresql://localhost/synthetic_test",
        "postgresql://synthetic@localhost/synthetic_test",
        "postgresql://:synthetic-test-only@localhost/synthetic_test",
        "postgresql://synthetic:synthetic-test-only@/synthetic_test",
        "postgresql://synthetic:synthetic-test-only@localhost",
        "postgresql://synthetic:synthetic-test-only@localhost/",
        "sqlite://synthetic/synthetic_test",
    ],
)
def test_invalid_database_url_is_rejected_without_exposing_its_contents(monkeypatch, raw_url):
    clear_database_config(monkeypatch)
    monkeypatch.setenv("DATABASE_URL", raw_url)
    with pytest.raises(ConfigurationError) as error:
        database_url()
    assert "synthetic" not in str(error.value)
    assert "://" not in str(error.value)
    assert error.value.__suppress_context__


def test_database_failure_does_not_expose_sql_or_user_input(caplog):
    engine = create_engine("sqlite://", hide_parameters=True)

    def uninitialized_database():
        with Session(engine) as session:
            yield session

    app.dependency_overrides[get_session] = uninitialized_database
    try:
        response = TestClient(app).get("/api/boards")
        assert response.status_code == 503
        assert response.json() == {"detail": "Base de données indisponible."}
        assert "SELECT" not in caplog.text
        assert "no such table" not in caplog.text
        assert "sqlite://" not in caplog.text
    finally:
        app.dependency_overrides.clear()
        engine.dispose()
