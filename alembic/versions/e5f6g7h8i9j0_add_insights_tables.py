"""Add insights and insight_runs tables

Revision ID: e5f6g7h8i9j0
Revises: d4e5f6g7h8i9
Create Date: 2026-08-09 12:00:00.000000

Creates:
  - insights       : generated sales intelligence insight records
  - insight_runs   : metadata for each analysis run
"""

import sqlalchemy as sa
from alembic import op

revision = 'e5f6g7h8i9j0'
down_revision = 'd4e5f6g7h8i9'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'insight_runs',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('started_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('completed_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('triggered_by', sa.String(100), nullable=True),
        sa.Column('policy_evaluations_scanned', sa.Integer(), nullable=True),
        sa.Column('audit_logs_scanned', sa.Integer(), nullable=True),
        sa.Column('insights_generated', sa.Integer(), nullable=True),
        sa.Column('critical_count', sa.Integer(), nullable=True),
        sa.Column('warning_count', sa.Integer(), nullable=True),
        sa.Column('info_count', sa.Integer(), nullable=True),
        sa.Column('error_message', sa.Text(), nullable=True),
        sa.Column('success', sa.Boolean(), nullable=False, server_default='true'),
    )

    op.create_table(
        'insights',
        sa.Column('id', sa.Integer(), primary_key=True, index=True),
        sa.Column('analysis_run_id', sa.String(36), nullable=False, index=True),
        sa.Column('insight_category', sa.String(50), nullable=False, index=True),
        sa.Column('insight_type', sa.String(50), nullable=False),
        sa.Column('severity', sa.String(20), nullable=False, index=True),
        sa.Column('confidence', sa.Float(), nullable=True),
        sa.Column('title', sa.String(255), nullable=False),
        sa.Column('description', sa.Text(), nullable=False),
        sa.Column('recommended_action', sa.Text(), nullable=True),
        sa.Column('evidence', sa.JSON(), nullable=True),
        sa.Column('generated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False, index=True),
    )


def downgrade() -> None:
    op.drop_table('insights')
    op.drop_table('insight_runs')
