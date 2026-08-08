"""Add ai_policies and policy_evaluations tables

Revision ID: d4e5f6g7h8i9
Revises: c3d4e5f6g7h8
Create Date: 2026-08-08 12:00:00.000000

Creates:
  - ai_policies            : editable business rule store (3 seed rows)
  - policy_evaluations     : immutable evaluation audit log
"""

import sqlalchemy as sa
from alembic import op

revision = 'd4e5f6g7h8i9'
down_revision = 'c3d4e5f6g7h8'
branch_labels = None
depends_on = None


def upgrade() -> None:
    # ── ai_policies ──────────────────────────────────────────────────────────
    op.create_table(
        'ai_policies',
        sa.Column('id', sa.Integer(), primary_key=True, index=True),
        sa.Column('name', sa.String(255), nullable=False, index=True),
        sa.Column('description', sa.Text(), nullable=True),
        sa.Column('policy_type', sa.String(100), nullable=False, index=True),
        sa.Column('configuration', sa.JSON(), nullable=False),
        sa.Column('enabled', sa.Boolean(), nullable=False, server_default='true'),
        sa.Column('execution_count', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('last_executed_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index('ix_ai_policies_enabled', 'ai_policies', ['enabled'])

    # ── policy_evaluations ───────────────────────────────────────────────────
    op.create_table(
        'policy_evaluations',
        sa.Column('id', sa.Integer(), primary_key=True, index=True),
        sa.Column('policy_id', sa.Integer(), nullable=False, index=True),
        sa.Column('policy_name', sa.String(255), nullable=True),
        sa.Column('policy_type', sa.String(100), nullable=True),
        sa.Column('lead_id', sa.String(255), nullable=True, index=True),
        sa.Column('input_data', sa.JSON(), nullable=True),
        sa.Column('threshold_used', sa.Float(), nullable=True),
        sa.Column('allowed', sa.Boolean(), nullable=False),
        sa.Column('result', sa.String(50), nullable=False),
        sa.Column('reason', sa.Text(), nullable=False),
        sa.Column('action', sa.String(100), nullable=False),
        sa.Column('evaluated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False, index=True),
    )


def downgrade() -> None:
    op.drop_table('policy_evaluations')
    op.drop_index('ix_ai_policies_enabled', table_name='ai_policies')
    op.drop_table('ai_policies')
