"""Indexes for hot operational and session queries."""

from alembic import op
from app.db import Base

revision = "0003_reliability_indexes"
down_revision = "0002_evidence_registry"
branch_labels = None
depends_on = None
NAMES = {
    "ix_cases_owner_status",
    "ix_jobs_case_status",
    "ix_events_action_created",
    "ix_events_case_action_created",
    "ix_sessions_user_expiry",
}


def upgrade():
    for table in Base.metadata.tables.values():
        for index in table.indexes:
            if index.name in NAMES:
                index.create(op.get_bind(), checkfirst=True)


def downgrade():
    for table in Base.metadata.tables.values():
        for index in table.indexes:
            if index.name in NAMES:
                index.drop(op.get_bind(), checkfirst=True)
