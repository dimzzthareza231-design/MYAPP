"""Create patient registry base tables."""

from alembic import op
import sqlalchemy as sa

revision = "0001_patient_registry_base"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "pasien",
        sa.Column("no_rm", sa.Text(), nullable=False),
        sa.Column("nik", sa.Text()),
        sa.Column("nama", sa.Text(), nullable=False),
        sa.Column("tanggal_lahir", sa.Text()),
        sa.Column("jenis_kelamin", sa.Text()),
        sa.Column("no_hp", sa.Text()),
        sa.Column("email", sa.Text()),
        sa.Column("alamat", sa.Text()),
        sa.Column("golongan_darah", sa.Text()),
        sa.Column("penjamin", sa.Text()),
        sa.Column("no_bpjs", sa.Text()),
        sa.Column("status", sa.Text()),
        sa.Column("alergi", sa.Text()),
        sa.Column("riwayat_penyakit", sa.Text()),
        sa.Column("kontak_darurat_nama", sa.Text()),
        sa.Column("kontak_darurat_hp", sa.Text()),
        sa.Column("created_at", sa.Text()),
        sa.Column("updated_at", sa.Text(), nullable=False),
        sa.Column("row_hash", sa.Text(), nullable=False),
        sa.PrimaryKeyConstraint("no_rm"),
    )
    op.create_index("idx_pasien_hp", "pasien", ["no_hp"])

    op.create_table(
        "janji_temu",
        sa.Column("id", sa.Text(), nullable=False),
        sa.Column("no_rm", sa.Text(), nullable=False),
        sa.Column("pasien_nama", sa.Text()),
        sa.Column("poli", sa.Text()),
        sa.Column("dokter", sa.Text()),
        sa.Column("tanggal", sa.Text()),
        sa.Column("jam_praktek", sa.Text()),
        sa.Column("nomor_antrian", sa.Text()),
        sa.Column("status", sa.Text()),
        sa.Column("tipe", sa.Text()),
        sa.Column("keluhan", sa.Text()),
        sa.Column("sumber", sa.Text()),
        sa.Column("checked_in_at", sa.Text()),
        sa.Column("checked_in_by", sa.Text()),
        sa.Column("cabang_id", sa.Text()),
        sa.Column("created_at", sa.Text()),
        sa.Column("updated_at", sa.Text(), nullable=False),
        sa.Column("row_hash", sa.Text(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("idx_janji_temu_rm", "janji_temu", ["no_rm", "tanggal"])


def downgrade() -> None:
    op.drop_index("idx_janji_temu_rm", table_name="janji_temu")
    op.drop_table("janji_temu")
    op.drop_index("idx_pasien_hp", table_name="pasien")
    op.drop_table("pasien")
