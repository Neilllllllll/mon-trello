"""Mutations atomiques : un verrou de tableau protège tous ses éléments."""

from collections.abc import Iterator
from contextlib import contextmanager
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app import schemas
from app.models import Board, Card, Column, utc_now


def board_query():
    return select(Board).options(selectinload(Board.columns).selectinload(Column.cards))


def get_board(session: Session, board_id: UUID) -> Board:
    board = session.scalar(board_query().where(Board.id == board_id))
    if board is None:
        raise HTTPException(404, "Tableau introuvable.")
    return board


@contextmanager
def locked_board(
    session: Session,
    board_id: UUID,
    expected_revision: int,
    *,
    allow_archived: bool = False,
) -> Iterator[Board]:
    with session.begin():
        # Charger les enfants seulement après le verrou évite une lecture périmée
        # lorsqu'une autre transaction vient de terminer sa mutation.
        board = session.scalar(
            select(Board)
            .where(Board.id == board_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if board is None:
            raise HTTPException(404, "Tableau introuvable.")
        if board.revision != expected_revision:
            raise HTTPException(
                409, "Révision périmée. Le tableau a été modifié. Rechargez-le avant de réessayer."
            )
        if board.archived and not allow_archived:
            raise HTTPException(409, "Restaurez le tableau avant de modifier son contenu.")
        session.scalar(board_query().where(Board.id == board_id))
        yield board


def find_column(board: Board, column_id: UUID) -> Column:
    column = next((column for column in board.columns if column.id == column_id), None)
    if column is None:
        raise HTTPException(404, "Colonne introuvable dans ce tableau.")
    return column


def find_card(board: Board, card_id: UUID) -> Card:
    card = next(
        (card for column in board.columns for card in column.cards if card.id == card_id),
        None,
    )
    if card is None:
        raise HTTPException(404, "Carte introuvable dans ce tableau.")
    return card


def order_columns(board: Board, columns: list[Column]) -> None:
    board.columns[:] = columns
    for position, column in enumerate(columns):
        column.position = position


def order_cards(column: Column, cards: list[Card]) -> None:
    column.cards[:] = cards
    for position, card in enumerate(cards):
        card.position = position


def finish(session: Session, board: Board) -> schemas.BoardDetail:
    board.revision += 1
    board.updated_at = utc_now()
    session.flush()
    return schemas.BoardDetail.model_validate(board)


def create_board(session: Session, payload: schemas.BoardCreate) -> schemas.BoardDetail:
    with session.begin():
        board = Board(**payload.model_dump())
        board.columns = [
            Column(title=title, position=position, cards=[])
            for position, title in enumerate(["À faire", "En cours", "Terminé"])
        ]
        session.add(board)
        session.flush()
        return schemas.BoardDetail.model_validate(board)


def patch_board(
    session: Session,
    board_id: UUID,
    payload: schemas.BoardPatch,
) -> schemas.BoardDetail:
    with locked_board(session, board_id, payload.expected_revision, allow_archived=True) as board:
        for key, value in payload.model_dump(
            exclude_unset=True, exclude={"expected_revision"}
        ).items():
            setattr(board, key, value)
        return finish(session, board)


def create_column(
    session: Session,
    board_id: UUID,
    payload: schemas.ColumnCreate,
) -> schemas.BoardDetail:
    with locked_board(session, board_id, payload.expected_revision) as board:
        board.columns.append(Column(title=payload.title, position=len(board.columns), cards=[]))
        return finish(session, board)


def patch_column(
    session: Session,
    board_id: UUID,
    column_id: UUID,
    payload: schemas.ColumnPatch,
) -> schemas.BoardDetail:
    with locked_board(session, board_id, payload.expected_revision) as board:
        find_column(board, column_id).title = payload.title
        return finish(session, board)


def delete_column(
    session: Session,
    board_id: UUID,
    column_id: UUID,
    expected_revision: int,
) -> schemas.BoardDetail:
    with locked_board(session, board_id, expected_revision) as board:
        column = find_column(board, column_id)
        if column.cards:
            raise HTTPException(409, "La colonne contient encore des cartes, archivées ou actives.")
        order_columns(board, [item for item in board.columns if item.id != column_id])
        return finish(session, board)


def reorder_columns(
    session: Session,
    board_id: UUID,
    payload: schemas.ColumnOrder,
) -> schemas.BoardDetail:
    with locked_board(session, board_id, payload.expected_revision) as board:
        lookup = {column.id: column for column in board.columns}
        if len(payload.column_ids) != len(lookup) or set(payload.column_ids) != set(lookup):
            raise HTTPException(422, "La liste doit être une permutation exacte des colonnes.")
        order_columns(board, [lookup[column_id] for column_id in payload.column_ids])
        return finish(session, board)


def card_values(payload, *, exclude_unset=False):
    values = payload.model_dump(
        exclude={"expected_revision", "column_id"},
        exclude_unset=exclude_unset,
    )
    if "checklist" in values:
        values["checklist"] = [item.model_dump(mode="json") for item in payload.checklist]
    return values


def create_card(
    session: Session,
    board_id: UUID,
    payload: schemas.CardCreate,
) -> schemas.BoardDetail:
    with locked_board(session, board_id, payload.expected_revision) as board:
        column = find_column(board, payload.column_id)
        card = Card(**card_values(payload), position=0)
        active = [item for item in column.cards if not item.archived]
        archived = [item for item in column.cards if item.archived]
        (archived if card.archived else active).append(card)
        order_cards(column, active + archived)
        return finish(session, board)


def patch_card(
    session: Session,
    board_id: UUID,
    card_id: UUID,
    payload: schemas.CardPatch,
) -> schemas.BoardDetail:
    with locked_board(session, board_id, payload.expected_revision) as board:
        card = find_card(board, card_id)
        previously_archived = card.archived
        for key, value in card_values(payload, exclude_unset=True).items():
            setattr(card, key, value)
        card.updated_at = utc_now()
        if previously_archived != card.archived:
            column = card.column
            active = [item for item in column.cards if item is not card and not item.archived]
            archived = [item for item in column.cards if item is not card and item.archived]
            (archived if card.archived else active).append(card)
            order_cards(column, active + archived)
        return finish(session, board)


def move_card(
    session: Session,
    board_id: UUID,
    card_id: UUID,
    payload: schemas.CardMove,
) -> schemas.BoardDetail:
    with locked_board(session, board_id, payload.expected_revision) as board:
        card = find_card(board, card_id)
        if card.archived:
            raise HTTPException(409, "Restaurez la carte avant de la déplacer.")
        source = card.column
        target = find_column(board, payload.column_id)
        active = [item for item in target.cards if item is not card and not item.archived]
        archived = [item for item in target.cards if item.archived]
        if payload.position > len(active):
            raise HTTPException(422, "Position en dehors des cartes actives de la colonne.")
        if source is not target:
            card.column = target
            order_cards(source, list(source.cards))
        active.insert(payload.position, card)
        order_cards(target, active + archived)
        card.updated_at = utc_now()
        return finish(session, board)
