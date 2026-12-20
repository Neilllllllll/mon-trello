from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy import text
from sqlalchemy.orm import Session

from app import schemas, services
from app.database import get_session

router = APIRouter(prefix="/api")
Database = Annotated[Session, Depends(get_session)]


@router.get("/health/live")
def live() -> dict[str, str]:
    return {"status": "ok"}


@router.get("/health/ready")
def ready(session: Database) -> dict[str, str]:
    session.execute(text("SELECT 1"))
    return {"status": "ok"}


@router.get("/boards", response_model=list[schemas.BoardSummary])
def list_boards(session: Database, archived: bool = False):
    boards = session.scalars(
        services.board_query()
        .where(services.Board.archived == archived)
        .order_by(services.Board.updated_at.desc(), services.Board.id)
    ).all()
    return [schemas.BoardSummary.model_validate(board) for board in boards]


@router.post("/boards", response_model=schemas.BoardDetail, status_code=201)
def create_board(payload: schemas.BoardCreate, session: Database):
    return services.create_board(session, payload)


@router.get("/boards/{board_id}", response_model=schemas.BoardDetail)
def get_board(board_id: UUID, session: Database):
    return schemas.BoardDetail.model_validate(services.get_board(session, board_id))


@router.patch("/boards/{board_id}", response_model=schemas.BoardDetail)
def patch_board(board_id: UUID, payload: schemas.BoardPatch, session: Database):
    return services.patch_board(session, board_id, payload)


@router.post("/boards/{board_id}/columns", response_model=schemas.BoardDetail, status_code=201)
def create_column(board_id: UUID, payload: schemas.ColumnCreate, session: Database):
    return services.create_column(session, board_id, payload)


@router.patch("/boards/{board_id}/columns/{column_id}", response_model=schemas.BoardDetail)
def patch_column(board_id: UUID, column_id: UUID, payload: schemas.ColumnPatch, session: Database):
    return services.patch_column(session, board_id, column_id, payload)


@router.delete("/boards/{board_id}/columns/{column_id}", response_model=schemas.BoardDetail)
def delete_column(
    board_id: UUID,
    column_id: UUID,
    session: Database,
    expected_revision: Annotated[int, Query(ge=1)],
):
    return services.delete_column(session, board_id, column_id, expected_revision)


@router.put("/boards/{board_id}/columns/order", response_model=schemas.BoardDetail)
def reorder_columns(board_id: UUID, payload: schemas.ColumnOrder, session: Database):
    return services.reorder_columns(session, board_id, payload)


@router.post("/boards/{board_id}/cards", response_model=schemas.BoardDetail, status_code=201)
def create_card(board_id: UUID, payload: schemas.CardCreate, session: Database):
    return services.create_card(session, board_id, payload)


@router.patch("/boards/{board_id}/cards/{card_id}", response_model=schemas.BoardDetail)
def patch_card(board_id: UUID, card_id: UUID, payload: schemas.CardPatch, session: Database):
    return services.patch_card(session, board_id, card_id, payload)


@router.post("/boards/{board_id}/cards/{card_id}/move", response_model=schemas.BoardDetail)
def move_card(board_id: UUID, card_id: UUID, payload: schemas.CardMove, session: Database):
    return services.move_card(session, board_id, card_id, payload)
