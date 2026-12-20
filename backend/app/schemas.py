import re
from datetime import UTC, date, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    StringConstraints,
    field_serializer,
    field_validator,
    model_validator,
)

BoardTitle = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
ColumnTitle = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
CardTitle = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Label = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=32)]
CheckText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
BoardDescription = Annotated[str, Field(max_length=5000)]
CardDescription = Annotated[str, Field(max_length=20000)]
Category = Literal["school", "work", "personal"]
Revision = Annotated[int, Field(strict=True, ge=1)]


class Schema(BaseModel):
    model_config = ConfigDict(extra="forbid", from_attributes=True)


class ChecklistItem(Schema):
    id: UUID
    text: CheckText
    completed: StrictBool = False


Labels = Annotated[list[Label], Field(max_length=10)]
Checklist = Annotated[list[ChecklistItem], Field(max_length=100)]


class BoardCreate(Schema):
    title: BoardTitle
    description: BoardDescription = ""
    category: Category


class Mutation(Schema):
    expected_revision: Revision


class Patch(Mutation):
    @model_validator(mode="before")
    @classmethod
    def reject_null_values(cls, data):
        if isinstance(data, dict):
            if any(value is None for key, value in data.items() if key != "due_date"):
                raise ValueError("Seule l'échéance peut être nulle.")
            if set(data) == {"expected_revision"}:
                raise ValueError("Aucun champ à modifier.")
        return data


class BoardPatch(Patch):
    title: BoardTitle | None = None
    description: BoardDescription | None = None
    category: Category | None = None
    archived: StrictBool | None = None


class ColumnCreate(Mutation):
    title: ColumnTitle


class ColumnPatch(Mutation):
    title: ColumnTitle


class ColumnOrder(Mutation):
    column_ids: list[UUID]


class CardValidation(Schema):
    @field_validator("checklist", check_fields=False)
    @classmethod
    def unique_checklist_ids(cls, items):
        if items is not None and len({item.id for item in items}) != len(items):
            raise ValueError("Les identifiants de checklist doivent être uniques.")
        return items

    @field_validator("due_date", mode="before", check_fields=False)
    @classmethod
    def date_only(cls, value):
        if value is not None and (
            not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value)
        ):
            raise ValueError("L'échéance doit être une date YYYY-MM-DD.")
        return value


class CardCreate(Mutation, CardValidation):
    column_id: UUID
    title: CardTitle
    description: CardDescription = ""
    due_date: date | None = None
    labels: Labels = Field(default_factory=list)
    checklist: Checklist = Field(default_factory=list)
    archived: StrictBool = False


class CardPatch(Patch, CardValidation):
    title: CardTitle | None = None
    description: CardDescription | None = None
    due_date: date | None = None
    labels: Labels | None = None
    checklist: Checklist | None = None
    archived: StrictBool | None = None


class CardMove(Mutation):
    column_id: UUID
    position: Annotated[int, Field(strict=True, ge=0)]


class Timestamps(Schema):
    created_at: datetime
    updated_at: datetime

    @field_serializer("created_at", "updated_at")
    def utc_timestamp(self, value: datetime) -> str:
        return (
            value.replace(tzinfo=value.tzinfo or UTC)
            .astimezone(UTC)
            .isoformat()
            .replace("+00:00", "Z")
        )


class CardResponse(Timestamps):
    id: UUID
    column_id: UUID
    title: str
    description: str
    due_date: date | None
    labels: list[str]
    checklist: list[ChecklistItem]
    archived: bool
    position: int


class ColumnResponse(Schema):
    id: UUID
    board_id: UUID
    title: str
    position: int
    cards: list[CardResponse]


class BoardSummary(Timestamps):
    id: UUID
    title: str
    description: str
    category: Category
    archived: bool
    revision: int
    card_count: int


class BoardDetail(BoardSummary):
    columns: list[ColumnResponse]
