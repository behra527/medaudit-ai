"""Dedicated evidence and model registry tables with legacy backfill."""

from alembic import op
from sqlalchemy.orm import Session
from app.db import SourceSpan, ClinicalFact, ModelRegistry
from app.evidence_store import backfill

revision = "0002_evidence_registry"
down_revision = "0001_release_schema"
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()
    for cls in (SourceSpan, ClinicalFact, ModelRegistry):
        cls.__table__.create(bind, checkfirst=True)
    with Session(bind=bind, join_transaction_mode="rollback_only") as s:
        backfill(s)
        s.flush()
        s.commit()


def downgrade():
    raise RuntimeError("Restore a verified backup instead of destructive downgrade")
