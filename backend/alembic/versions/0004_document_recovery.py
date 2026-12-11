"""Allow explicit same-byte recovery of withdrawn records; active duplicates still blocked under case lock."""

from alembic import op
import sqlalchemy as sa

revision = "0004_document_recovery"
down_revision = "0003_reliability_indexes"
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()
    ins = sa.inspect(bind)
    constraints = [
        c
        for c in ins.get_unique_constraints("documents")
        if set(c["column_names"]) == {"case_id", "checksum"}
    ]
    if bind.dialect.name == "sqlite":
        # env.py disables FK enforcement only for migration, checks integrity before commit.
        if constraints:
            with op.batch_alter_table(
                "documents",
                recreate="always",
                naming_convention={
                    "uq": "uq_%(table_name)s_%(column_0_name)s_%(column_1_name)s"
                },
            ) as batch:
                batch.drop_constraint(
                    constraints[0]["name"] or "uq_documents_case_id_checksum",
                    type_="unique",
                )
    else:
        for c in constraints:
            op.drop_constraint(c["name"], "documents", type_="unique")
    if "ix_documents_case_checksum" not in {
        i["name"] for i in sa.inspect(bind).get_indexes("documents")
    }:
        op.create_index(
            "ix_documents_case_checksum", "documents", ["case_id", "checksum"]
        )


def downgrade():
    raise RuntimeError(
        "Restore a verified pre-upgrade backup rather than discarding historical duplicate documents."
    )
