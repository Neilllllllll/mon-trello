import subprocess
import sys
from pathlib import Path

import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.exc import InterfaceError, OperationalError, ProgrammingError, TimeoutError

from app.settings import ConfigurationError


class Clock:
    def __init__(self):
        self.now = 0.0
        self.sleeps = []

    def __call__(self):
        return self.now

    def sleep(self, seconds):
        self.sleeps.append(seconds)
        self.now += seconds


@pytest.fixture
def engine():
    engine = create_engine("sqlite://", hide_parameters=True)
    try:
        yield engine
    finally:
        engine.dispose()


def test_ready_database_executes_select_and_returns_connection_to_pool(engine):
    from app.wait_for_database import wait_for_database

    statements = []
    returned_connections = []
    event.listen(
        engine,
        "before_cursor_execute",
        lambda conn, cursor, statement, params, context, many: statements.append(statement),
    )
    event.listen(
        engine, "checkin", lambda connection, record: returned_connections.append(connection)
    )
    clock = Clock()

    assert wait_for_database(engine=engine, clock=clock, sleep=clock.sleep)
    assert statements == ["SELECT 1"]
    assert len(returned_connections) == 1
    assert clock.sleeps == []


@pytest.mark.parametrize("error_type", [OperationalError, InterfaceError, TimeoutError])
def test_transient_database_errors_are_retried_until_connection_succeeds(
    engine, monkeypatch, error_type
):
    from app.wait_for_database import wait_for_database

    connect = engine.connect
    attempt_times = []
    clock = Clock()

    def initially_unavailable():
        attempt_times.append(clock.now)
        if len(attempt_times) < 3:
            if error_type is TimeoutError:
                raise error_type("synthetic diagnostic")
            raise error_type(None, None, Exception("synthetic diagnostic"))
        return connect()

    monkeypatch.setattr(engine, "connect", initially_unavailable)

    assert wait_for_database(engine=engine, clock=clock, sleep=clock.sleep)
    assert attempt_times == [0, 2, 4]
    assert clock.sleeps == [2, 2]


def test_unavailable_database_stops_at_deadline_without_oversleeping(engine, monkeypatch, capsys):
    from app.wait_for_database import wait_for_database

    clock = Clock()
    attempt_times = []

    def unavailable():
        attempt_times.append(clock.now)
        raise OperationalError(None, None, Exception("synthetic diagnostic"))

    monkeypatch.setattr(engine, "connect", unavailable)

    assert not wait_for_database(timeout=5, engine=engine, clock=clock, sleep=clock.sleep)
    assert attempt_times == [0, 2, 4]
    assert clock.sleeps == [2, 2, 1]
    assert clock.now == 5
    assert capsys.readouterr() == ("", "")


def test_time_spent_connecting_counts_toward_deadline(engine, monkeypatch):
    from app.wait_for_database import wait_for_database

    clock = Clock()
    attempt_times = []

    def slow_unavailable():
        attempt_times.append(clock.now)
        clock.now += 1.5
        raise OperationalError(None, None, Exception("synthetic diagnostic"))

    monkeypatch.setattr(engine, "connect", slow_unavailable)

    assert not wait_for_database(timeout=5, engine=engine, clock=clock, sleep=clock.sleep)
    assert attempt_times == [0, 3.5]
    assert clock.sleeps == [2]
    assert clock.now == 5


def test_failed_select_returns_connection_to_pool_before_retry(engine):
    from app.wait_for_database import wait_for_database

    returned_connections = []
    clock = Clock()

    def failed_query(conn, cursor, statement, params, context, many):
        raise OperationalError(None, None, Exception("synthetic diagnostic"))

    event.listen(engine, "before_cursor_execute", failed_query)
    event.listen(
        engine, "checkin", lambda connection, record: returned_connections.append(connection)
    )

    assert not wait_for_database(timeout=3, engine=engine, clock=clock, sleep=clock.sleep)
    assert len(returned_connections) == 2
    assert clock.sleeps == [2, 1]


def test_configuration_error_does_not_retry(monkeypatch):
    import app.wait_for_database as readiness

    clock = Clock()

    def invalid_configuration():
        raise ConfigurationError("synthetic configuration diagnostic")

    monkeypatch.setattr(readiness, "get_engine", invalid_configuration)

    with pytest.raises(ConfigurationError):
        readiness.wait_for_database(clock=clock, sleep=clock.sleep)
    assert clock.sleeps == []


def test_unexpected_error_is_not_treated_as_transient(engine, monkeypatch):
    from app.wait_for_database import wait_for_database

    clock = Clock()

    def unexpected_failure():
        raise RuntimeError("synthetic programming error")

    monkeypatch.setattr(engine, "connect", unexpected_failure)

    with pytest.raises(RuntimeError, match="synthetic programming error"):
        wait_for_database(engine=engine, clock=clock, sleep=clock.sleep)
    assert clock.sleeps == []


def test_main_reports_unavailability_without_diagnostics(monkeypatch, capsys):
    import app.wait_for_database as readiness

    monkeypatch.setattr(readiness, "wait_for_database", lambda: False)

    assert readiness.main() == 1
    output = capsys.readouterr()
    assert output.out == ""
    assert "Base de données indisponible" in output.err
    assert "synthetic" not in output.err
    assert "://" not in output.err


def test_main_sanitizes_configuration_error(monkeypatch, capsys):
    import app.wait_for_database as readiness

    def invalid_configuration():
        raise ConfigurationError(
            "postgresql://synthetic:synthetic-test-only@localhost/synthetic_test"
        )

    monkeypatch.setattr(readiness, "get_engine", invalid_configuration)

    assert readiness.main() == 1
    output = capsys.readouterr()
    assert output.out == ""
    assert "Configuration de base de données invalide" in output.err
    assert "synthetic" not in output.err
    assert "://" not in output.err


def test_main_sanitizes_non_transient_database_error_without_retry(engine, monkeypatch, capsys):
    import app.wait_for_database as readiness

    attempt_count = 0

    def invalid_query():
        nonlocal attempt_count
        attempt_count += 1
        raise ProgrammingError(
            "SELECT synthetic",
            {"synthetic_parameter": "synthetic-test-only"},
            Exception("postgresql://synthetic:synthetic-test-only@localhost/synthetic_test"),
        )

    monkeypatch.setattr(readiness, "get_engine", lambda: engine)
    monkeypatch.setattr(engine, "connect", invalid_query)

    assert readiness.main() == 1
    assert attempt_count == 1
    output = capsys.readouterr()
    assert output.out == ""
    assert "Base de données indisponible" in output.err
    assert "SELECT" not in output.err
    assert "synthetic" not in output.err
    assert "://" not in output.err


@pytest.mark.parametrize(
    ("raw_url", "expected_code"),
    [(None, 1), ("", 1), ("synthetic-invalid-url", 1), ("sqlite://", 0)],
)
def test_module_cli_reports_connection_result_without_exposing_configuration(
    raw_url, expected_code
):
    environment = {} if raw_url is None else {"DATABASE_URL": raw_url}
    result = subprocess.run(
        [sys.executable, "-m", "app.wait_for_database"],
        cwd=Path(__file__).resolve().parents[1],
        env=environment,
        capture_output=True,
        text=True,
        timeout=5,
        check=False,
    )

    assert result.returncode == expected_code
    assert result.stdout == ""
    if expected_code == 0:
        assert result.stderr == ""
    else:
        assert "Configuration de base de données" in result.stderr
        assert "Traceback" not in result.stderr
        assert "synthetic" not in result.stderr
        assert "://" not in result.stderr
