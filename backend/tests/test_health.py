from fastapi.testclient import TestClient

from app.main import app


def test_liveness_without_database_configuration():
    response = TestClient(app).get("/api/health/live")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}
