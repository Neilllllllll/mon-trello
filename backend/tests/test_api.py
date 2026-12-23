from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.database import get_session
from app.main import app
from app.models import Base


@pytest.fixture
def client():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)

    def override_session():
        with Session(engine) as session:
            yield session

    app.dependency_overrides[get_session] = override_session
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()
    engine.dispose()


def create_board(client, title="Projet fictif"):
    response = client.post("/api/boards", json={"title": title, "category": "personal"})
    assert response.status_code == 201, response.text
    return response.json()


def mutate(client, method, board, path="", **payload):
    response = getattr(client, method)(
        f"/api/boards/{board['id']}{path}",
        json={"expected_revision": board["revision"], **payload},
    )
    assert response.status_code in (200, 201), response.text
    updated = response.json()
    assert updated["revision"] == board["revision"] + 1
    return updated


def add_card(client, board, title, column=0, **payload):
    return mutate(
        client,
        "post",
        board,
        "/cards",
        column_id=board["columns"][column]["id"],
        title=title,
        **payload,
    )


def titles(board, column=0):
    return [card["title"] for card in board["columns"][column]["cards"]]


def test_board_creation_defaults_and_archive_filters(client):
    board = create_board(client, "  Projet fictif  ")
    assert board["title"] == "Projet fictif"
    assert board["revision"] == 1
    assert board["description"] == ""
    assert [column["title"] for column in board["columns"]] == ["À faire", "En cours", "Terminé"]
    assert [column["position"] for column in board["columns"]] == [0, 1, 2]
    assert board["card_count"] == 0
    assert board["created_at"].endswith("Z")
    assert client.get("/api/boards").json()[0]["id"] == board["id"]
    board = mutate(client, "patch", board, archived=True, category="school", description="Exemple")
    assert client.get("/api/boards").json() == []
    assert client.get("/api/boards?archived=true").json()[0]["id"] == board["id"]
    assert client.get(f"/api/boards/{board['id']}").json() == board


@pytest.mark.parametrize(
    "payload",
    [
        {"title": "  ", "category": "work"},
        {"title": "x" * 121, "category": "work"},
        {"title": "Exemple", "category": "other"},
        {"title": None, "category": "work"},
        {"title": "Exemple", "category": "work", "unexpected": True},
    ],
)
def test_invalid_board_payloads_leave_no_data(client, payload):
    assert client.post("/api/boards", json=payload).status_code == 422
    assert client.get("/api/boards").json() == []


def test_revision_conflict_does_not_overwrite_data(client):
    board = create_board(client)
    updated = mutate(client, "patch", board, title="Premier titre")
    response = client.patch(
        f"/api/boards/{board['id']}",
        json={
            "expected_revision": board["revision"],
            "title": "Titre périmé",
        },
    )
    assert response.status_code == 409
    assert client.get(f"/api/boards/{board['id']}").json() == updated


def test_column_reordering_rename_and_empty_deletion(client):
    board = create_board(client)
    board = mutate(client, "post", board, "/columns", title="  Revue  ")
    column_id = board["columns"][-1]["id"]
    board = mutate(client, "patch", board, f"/columns/{column_id}", title="Validation")
    ordered = [column["id"] for column in reversed(board["columns"])]
    board = mutate(client, "put", board, "/columns/order", column_ids=ordered)
    assert [column["id"] for column in board["columns"]] == ordered
    invalid = client.put(
        f"/api/boards/{board['id']}/columns/order",
        json={
            "expected_revision": board["revision"],
            "column_ids": ordered[:-1],
        },
    )
    assert invalid.status_code == 422
    duplicate = client.put(
        f"/api/boards/{board['id']}/columns/order",
        json={
            "expected_revision": board["revision"],
            "column_ids": [ordered[0]] * len(ordered),
        },
    )
    assert duplicate.status_code == 422
    response = client.delete(
        f"/api/boards/{board['id']}/columns/{column_id}?expected_revision={board['revision']}"
    )
    assert response.status_code == 200
    assert [column["position"] for column in response.json()["columns"]] == [0, 1, 2]


def test_card_fields_checklist_date_and_null_clearing(client):
    board = create_board(client)
    item_id = str(uuid4())
    board = add_card(
        client,
        board,
        "  Démonstration  ",
        description="Texte brut <b>exemple</b>",
        due_date="2027-01-05",
        labels=[" Important "],
        checklist=[{"id": item_id, "text": "  Vérifier  ", "completed": False}],
    )
    card = board["columns"][0]["cards"][0]
    assert card["title"] == "Démonstration"
    assert card["due_date"] == "2027-01-05"
    assert card["labels"] == ["Important"]
    assert card["checklist"] == [{"id": item_id, "text": "Vérifier", "completed": False}]
    assert board["card_count"] == 1
    board = mutate(
        client,
        "patch",
        board,
        f"/cards/{card['id']}",
        due_date=None,
        checklist=[{"id": item_id, "text": "Vérifier", "completed": True}],
    )
    assert board["columns"][0]["cards"][0]["due_date"] is None
    assert board["columns"][0]["cards"][0]["checklist"][0]["completed"] is True


@pytest.mark.parametrize(
    "fields",
    [
        {"title": " "},
        {"title": "x" * 201},
        {"description": None},
        {"description": "x" * 20001},
        {"labels": ["x"] * 11},
        {"labels": [" "]},
        {"labels": ["x" * 33]},
        {"checklist": None},
        {"due_date": "2027-02-30"},
        {"due_date": "2027-01-01T00:00:00Z"},
        {"unexpected": 1},
        {"archived": "false"},
    ],
)
def test_invalid_card_fields_rollback(client, fields):
    board = create_board(client)
    response = client.post(
        f"/api/boards/{board['id']}/cards",
        json={
            "expected_revision": board["revision"],
            "column_id": board["columns"][0]["id"],
            "title": "Carte fictive",
            **fields,
        },
    )
    assert response.status_code == 422
    assert client.get(f"/api/boards/{board['id']}").json() == board


def test_duplicate_checklist_ids_are_rejected(client):
    board = create_board(client)
    item = {"id": str(uuid4()), "text": "Étape", "completed": False}
    response = client.post(
        f"/api/boards/{board['id']}/cards",
        json={
            "expected_revision": board["revision"],
            "column_id": board["columns"][0]["id"],
            "title": "Carte fictive",
            "checklist": [item, item],
        },
    )
    assert response.status_code == 422


def test_checklist_order_and_states_survive_reordering_and_reload(client):
    board = create_board(client)
    steps = [
        {"id": str(uuid4()), "text": "Préparer un exemple", "completed": False},
        {"id": str(uuid4()), "text": "Relire la synthèse", "completed": True},
        {"id": str(uuid4()), "text": "Finaliser le test", "completed": False},
    ]
    board = add_card(client, board, "Carte synthétique", checklist=steps)
    card_id = board["columns"][0]["cards"][0]["id"]
    reordered = [steps[2], steps[0], steps[1]]
    board = mutate(client, "patch", board, f"/cards/{card_id}", checklist=reordered)
    reloaded = client.get(f"/api/boards/{board['id']}").json()
    assert reloaded["columns"][0]["cards"][0]["checklist"] == reordered


def test_card_move_forward_backward_and_across_columns(client):
    board = create_board(client)
    for title in ["A", "B", "C"]:
        board = add_card(client, board, title)
    card_id = board["columns"][0]["cards"][0]["id"]
    board = mutate(
        client,
        "post",
        board,
        f"/cards/{card_id}/move",
        column_id=board["columns"][0]["id"],
        position=2,
    )
    assert titles(board) == ["B", "C", "A"]
    board = mutate(
        client,
        "post",
        board,
        f"/cards/{card_id}/move",
        column_id=board["columns"][0]["id"],
        position=0,
    )
    assert titles(board) == ["A", "B", "C"]
    board = mutate(
        client,
        "post",
        board,
        f"/cards/{card_id}/move",
        column_id=board["columns"][1]["id"],
        position=0,
    )
    assert titles(board) == ["B", "C"]
    assert titles(board, 1) == ["A"]
    assert [card["position"] for card in board["columns"][0]["cards"]] == [0, 1]
    invalid = client.post(
        f"/api/boards/{board['id']}/cards/{card_id}/move",
        json={
            "expected_revision": board["revision"],
            "column_id": board["columns"][0]["id"],
            "position": 3,
        },
    )
    assert invalid.status_code == 422
    assert client.get(f"/api/boards/{board['id']}").json() == board


def test_archive_restore_and_moves_keep_archived_cards_after_active(client):
    board = create_board(client)
    for title in ["A", "B", "C"]:
        board = add_card(client, board, title)
    a_id = board["columns"][0]["cards"][0]["id"]
    b_id = board["columns"][0]["cards"][1]["id"]
    board = mutate(client, "patch", board, f"/cards/{b_id}", archived=True)
    assert titles(board) == ["A", "C", "B"]
    assert board["card_count"] == 2
    denied = client.post(
        f"/api/boards/{board['id']}/cards/{b_id}/move",
        json={
            "expected_revision": board["revision"],
            "column_id": board["columns"][1]["id"],
            "position": 0,
        },
    )
    assert denied.status_code == 409
    board = mutate(
        client,
        "post",
        board,
        f"/cards/{a_id}/move",
        column_id=board["columns"][0]["id"],
        position=1,
    )
    assert titles(board) == ["C", "A", "B"]
    board = add_card(client, board, "D")
    assert titles(board) == ["C", "A", "D", "B"]
    board = mutate(client, "patch", board, f"/cards/{b_id}", archived=False)
    assert titles(board) == ["C", "A", "D", "B"]
    assert board["card_count"] == 4
    assert [card["position"] for card in board["columns"][0]["cards"]] == [0, 1, 2, 3]


def test_nonempty_column_cannot_be_deleted_even_if_cards_archived(client):
    board = add_card(client, create_board(client), "À conserver")
    card_id = board["columns"][0]["cards"][0]["id"]
    board = mutate(client, "patch", board, f"/cards/{card_id}", archived=True)
    response = client.delete(
        f"/api/boards/{board['id']}/columns/{board['columns'][0]['id']}"
        f"?expected_revision={board['revision']}"
    )
    assert response.status_code == 409
    assert client.get(f"/api/boards/{board['id']}").json() == board


def test_nested_resources_cannot_cross_boards(client):
    first = add_card(client, create_board(client), "Carte privée fictive")
    second = create_board(client, "Second projet fictif")
    foreign_column = first["columns"][0]["id"]
    foreign_card = first["columns"][0]["cards"][0]["id"]
    cases = [
        ("patch", f"/columns/{foreign_column}", {"title": "Titre"}),
        ("patch", f"/cards/{foreign_card}", {"title": "Titre"}),
        ("post", "/cards", {"column_id": foreign_column, "title": "Titre"}),
        (
            "post",
            f"/cards/{foreign_card}/move",
            {"column_id": second["columns"][0]["id"], "position": 0},
        ),
    ]
    for method, path, payload in cases:
        response = getattr(client, method)(
            f"/api/boards/{second['id']}{path}",
            json={
                "expected_revision": second["revision"],
                **payload,
            },
        )
        assert response.status_code == 404
    own_card = add_card(client, second, "Carte locale")
    card_id = own_card["columns"][0]["cards"][0]["id"]
    response = client.post(
        f"/api/boards/{second['id']}/cards/{card_id}/move",
        json={
            "expected_revision": own_card["revision"],
            "column_id": foreign_column,
            "position": 0,
        },
    )
    assert response.status_code == 404
    assert client.get(f"/api/boards/{first['id']}").json() == first


def test_archived_board_blocks_child_writes_but_allows_restore(client):
    board = add_card(client, create_board(client), "Exemple")
    card_id = board["columns"][0]["cards"][0]["id"]
    board = mutate(client, "patch", board, archived=True)
    for method, path, payload in [
        ("post", "/columns", {"title": "Nouvelle"}),
        ("patch", f"/cards/{card_id}", {"title": "Interdit"}),
    ]:
        response = getattr(client, method)(
            f"/api/boards/{board['id']}{path}",
            json={
                "expected_revision": board["revision"],
                **payload,
            },
        )
        assert response.status_code == 409
    board = mutate(client, "patch", board, archived=False)
    board = mutate(client, "patch", board, f"/cards/{card_id}", title="Autorisé")
    assert titles(board) == ["Autorisé"]


@pytest.mark.parametrize(
    "payload",
    [
        {"expected_revision": 1, "title": None},
        {"expected_revision": 1, "archived": None},
        {"expected_revision": True, "title": "Exemple"},
        {"expected_revision": "1", "title": "Exemple"},
        {"expected_revision": 1, "unknown": "Exemple"},
    ],
)
def test_patch_rejects_null_unknown_and_noninteger_revision(client, payload):
    board = create_board(client)
    assert client.patch(f"/api/boards/{board['id']}", json=payload).status_code == 422
    assert client.get(f"/api/boards/{board['id']}").json() == board


def test_missing_resource_and_invalid_uuid(client):
    assert client.get(f"/api/boards/{uuid4()}").status_code == 404
    assert client.get("/api/boards/not-a-uuid").status_code == 422


def test_database_readiness(client):
    assert client.get("/api/health/ready").json() == {"status": "ok"}
