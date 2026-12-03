from sqlalchemy import Boolean, Index, Integer, Text, UniqueConstraint, text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class Patient(Base):
    __tablename__ = "pasien"

    no_rm: Mapped[str] = mapped_column(Text, primary_key=True)
    id: Mapped[str | None] = mapped_column(Text)
    nik: Mapped[str | None] = mapped_column(Text)
    nama: Mapped[str] = mapped_column(Text, nullable=False)
    tanggal_lahir: Mapped[str | None] = mapped_column(Text)
    jenis_kelamin: Mapped[str | None] = mapped_column(Text)
    no_hp: Mapped[str | None] = mapped_column(Text)
    email: Mapped[str | None] = mapped_column(Text)
    alamat: Mapped[str | None] = mapped_column(Text)
    golongan_darah: Mapped[str | None] = mapped_column(Text)
    penjamin: Mapped[str | None] = mapped_column(Text)
    no_bpjs: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str | None] = mapped_column(Text)
    alergi: Mapped[str | None] = mapped_column(Text)
    riwayat_penyakit: Mapped[str | None] = mapped_column(Text)
    kontak_darurat_nama: Mapped[str | None] = mapped_column(Text)
    kontak_darurat_hp: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[str | None] = mapped_column(Text)
    updated_at: Mapped[str] = mapped_column(Text, nullable=False)
    row_hash: Mapped[str] = mapped_column(Text, nullable=False)

    __table_args__ = (
        Index("idx_pasien_hp", "no_hp"),
        Index("uq_pasien_id", "id", unique=True),
        Index(
            "uq_pasien_nik",
            "nik",
            unique=True,
            sqlite_where=text("nik IS NOT NULL AND nik != ''"),
            postgresql_where=text("nik IS NOT NULL AND nik != ''"),
        ),
    )


class Appointment(Base):
    __tablename__ = "janji_temu"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    no_rm: Mapped[str] = mapped_column(Text, nullable=False)
    pasien_nama: Mapped[str | None] = mapped_column(Text)
    poli: Mapped[str | None] = mapped_column(Text)
    dokter: Mapped[str | None] = mapped_column(Text)
    tanggal: Mapped[str | None] = mapped_column(Text)
    jam_praktek: Mapped[str | None] = mapped_column(Text)
    nomor_antrian: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str | None] = mapped_column(Text)
    tipe: Mapped[str | None] = mapped_column(Text)
    keluhan: Mapped[str | None] = mapped_column(Text)
    sumber: Mapped[str | None] = mapped_column(Text)
    checked_in_at: Mapped[str | None] = mapped_column(Text)
    checked_in_by: Mapped[str | None] = mapped_column(Text)
    cabang_id: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[str | None] = mapped_column(Text)
    updated_at: Mapped[str] = mapped_column(Text, nullable=False)
    row_hash: Mapped[str] = mapped_column(Text, nullable=False)

    __table_args__ = (
        Index("idx_janji_temu_rm", "no_rm", "tanggal"),
        Index(
            "uq_janji_temu_queue",
            "tanggal",
            "poli",
            "nomor_antrian",
            unique=True,
            sqlite_where=text(
                "tanggal IS NOT NULL AND poli IS NOT NULL AND nomor_antrian IS NOT NULL"
            ),
            postgresql_where=text(
                "tanggal IS NOT NULL AND poli IS NOT NULL AND nomor_antrian IS NOT NULL"
            ),
        ),
    )


class StaffAccount(Base):
    __tablename__ = "staff_users"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    username: Mapped[str] = mapped_column(Text, nullable=False)
    nama: Mapped[str] = mapped_column(Text, nullable=False)
    role_id: Mapped[str] = mapped_column(Text, nullable=False)
    email: Mapped[str] = mapped_column(Text, nullable=False)
    password_hash: Mapped[str | None] = mapped_column(Text)
    aktif: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    dibuat_pada: Mapped[str] = mapped_column(Text, nullable=False)
    must_change_password: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    deleted: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    __table_args__ = (
        UniqueConstraint("username", name="uq_staff_users_username"),
        UniqueConstraint("email", name="uq_staff_users_email"),
        Index("idx_staff_users_role", "role_id"),
    )


class RolePermission(Base):
    __tablename__ = "role_permissions"

    role_id: Mapped[str] = mapped_column(Text, primary_key=True)
    modules_json: Mapped[str] = mapped_column(Text, nullable=False)
    updated_at: Mapped[str] = mapped_column(Text, nullable=False)


class StaffAuthAudit(Base):
    __tablename__ = "staff_auth_audit"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    user: Mapped[str] = mapped_column(Text, nullable=False)
    role: Mapped[str] = mapped_column(Text, nullable=False)
    action: Mapped[str] = mapped_column(Text, nullable=False)
    module: Mapped[str] = mapped_column(Text, nullable=False)
    ip: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    details: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[str] = mapped_column(Text, nullable=False)


class StaffStateImport(Base):
    __tablename__ = "staff_auth_import"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    checksum: Mapped[str] = mapped_column(Text, nullable=False)
    account_count: Mapped[int] = mapped_column(Integer, nullable=False)
    permission_count: Mapped[int] = mapped_column(Integer, nullable=False)
    imported_at: Mapped[str] = mapped_column(Text, nullable=False)
