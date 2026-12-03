"""Add pilot registry identity and uniqueness constraints."""

from alembic import op
import sqlalchemy as sa

revision = "0002_patient_registry_constraints"
down_revision = "0001_patient_registry_base"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("pasien", sa.Column("id", sa.Text(), nullable=True))
    op.create_index("uq_pasien_id", "pasien", ["id"], unique=True)
    op.create_index(
        "uq_pasien_nik",
        "pasien",
        ["nik"],
        unique=True,
        sqlite_where=sa.text("nik IS NOT NULL AND nik != ''"),
        postgresql_where=sa.text("nik IS NOT NULL AND nik != ''"),
    )
    op.create_index(
        "uq_janji_temu_queue",
        "janji_temu",
        ["tanggal", "poli", "nomor_antrian"],
        unique=True,
        sqlite_where=sa.text(
            "tanggal IS NOT NULL AND poli IS NOT NULL AND nomor_antrian IS NOT NULL"
        ),
        postgresql_where=sa.text(
            "tanggal IS NOT NULL AND poli IS NOT NULL AND nomor_antrian IS NOT NULL"
        ),
    )


def downgrade() -> None:
    op.drop_index("uq_janji_temu_queue", table_name="janji_temu")
    op.drop_index("uq_pasien_nik", table_name="pasien")
    op.drop_index("uq_pasien_id", table_name="pasien")
    op.drop_column("pasien", "id")
