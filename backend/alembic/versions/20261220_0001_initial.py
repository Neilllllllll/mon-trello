"""Create the initial Kanban schema.

Revision ID: 20261220_0001
Revises:
"""

import sqlalchemy as sa

from alembic import op

revision = "20261220_0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "boards",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.String(120), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("category", sa.String(16), nullable=False),
        sa.Column("archived", sa.Boolean(), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("category IN ('school', 'work', 'personal')", name="ck_boards_category"),
        sa.CheckConstraint("revision >= 1", name="ck_boards_revision"),
        sa.CheckConstraint("length(trim(title)) > 0", name="ck_boards_title"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_boards_archived", "boards", ["archived"])
    op.create_table(
        "columns",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("board_id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.String(80), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.CheckConstraint("position >= 0", name="ck_columns_position"),
        sa.CheckConstraint("length(trim(title)) > 0", name="ck_columns_title"),
        sa.ForeignKeyConstraint(["board_id"], ["boards.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_columns_board_position", "columns", ["board_id", "position"])
    op.create_table(
        "cards",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("column_id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("due_date", sa.Date(), nullable=True),
        sa.Column("labels", sa.JSON(), nullable=False),
        sa.Column("checklist", sa.JSON(), nullable=False),
        sa.Column("archived", sa.Boolean(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("position >= 0", name="ck_cards_position"),
        sa.CheckConstraint("length(trim(title)) > 0", name="ck_cards_title"),
        sa.ForeignKeyConstraint(["column_id"], ["columns.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_cards_column_position", "cards", ["column_id", "position"])


def downgrade():
    op.drop_index("ix_cards_column_position", table_name="cards")
    op.drop_table("cards")
    op.drop_index("ix_columns_board_position", table_name="columns")
    op.drop_table("columns")
    op.drop_index("ix_boards_archived", table_name="boards")
    op.drop_table("boards")
