import hashlib
import json
import logging
import secrets
import uuid
from datetime import date, datetime, timezone
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from starlette.concurrency import run_in_threadpool
from starlette.responses import JSONResponse

from backend.app.auth import (
    StaffIdentity,
    check_api_permission,
    is_viewer_write_denied,
    rule_for_request,
    verify_staff_token,
)
from backend.app.models import Appointment, Patient
from backend.app.permission_store import (
    PermissionStoreError,
    load_role_permission_overrides,
)

logger = logging.getLogger(__name__)

REGISTRY_ROLE_MODULES = {
    "viewer": ["pendaftaran"],
    "super_admin": ["pendaftaran"],
    "admin": ["pendaftaran"],
    "perawat": ["pendaftaran"],
    "bidan": ["pendaftaran"],
    "pendaftaran": ["pendaftaran"],
    "rekam_medis": ["pendaftaran"],
}


async def require_registry_staff(request: Request) -> StaffIdentity:
    secret = request.app.state.settings.staff_session_secret
    if len(secret) < 16:
        raise HTTPException(
            status_code=503,
            detail={
                "success": False,
                "code": "STAFF_AUTH_NOT_CONFIGURED",
                "message": "Sesi staf belum dikonfigurasi.",
            },
        )

    identity = verify_staff_token(request.headers.get("x-staff-token", ""), secret)
    if identity is None:
        raise HTTPException(
            status_code=401,
            detail={
                "success": False,
                "code": "STAFF_AUTH_REQUIRED",
                "message": "Sesi staf tidak valid. Silakan masuk ulang.",
            },
        )
    if is_viewer_write_denied(identity["roleId"], request.method):
        raise HTTPException(
            status_code=403,
            detail={
                "success": False,
                "message": "Akun viewer hanya bisa membaca data.",
            },
        )

    if rule_for_request(request.method, request.url.path) is not None:
        try:
            overrides = await run_in_threadpool(
                load_role_permission_overrides,
                request.app.state.database_engine,
            )
        except PermissionStoreError as error:
            logger.error(
                "Unable to load role permission overrides (%s)",
                type(error).__name__,
            )
            raise HTTPException(
                status_code=503,
                detail={
                    "success": False,
                    "code": "RBAC_OVERRIDE_UNAVAILABLE",
                    "message": "Izin modul belum dapat diverifikasi.",
                },
            ) from error

        denied = check_api_permission(
            identity["roleId"],
            request.method,
            request.url.path,
            REGISTRY_ROLE_MODULES,
            overrides,
        )
        if denied is not None:
            raise HTTPException(
                status_code=403,
                detail={
                    "success": False,
                    "code": "MODULE_FORBIDDEN",
                    "modules": list(denied.modules),
                    "message": "Role tidak memiliki izin modul pendaftaran.",
                },
            )
    return identity


class PatientCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    nik: str = Field(default="", max_length=16)
    nama: str = Field(min_length=1, max_length=200)
    tanggal_lahir: str = Field(min_length=10, max_length=10)
    jenis_kelamin: Literal["L", "P"]
    alamat: str = Field(min_length=1, max_length=500)
    no_hp: str = Field(default="-", max_length=40)
    golongan_darah: str = Field(default="-", max_length=10)
    penjamin: str = Field(default="Umum / Mandiri", max_length=100)
    no_bpjs: str | None = Field(default=None, max_length=40)
    alergi: list[str] = Field(default_factory=list, max_length=50)
    riwayat_penyakit: list[str] = Field(default_factory=list, max_length=50)

    @field_validator("nama", "alamat", mode="before")
    @classmethod
    def trim_required_text(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value

    @field_validator("tanggal_lahir")
    @classmethod
    def validate_birth_date(cls, value: str) -> str:
        try:
            parsed = date.fromisoformat(value)
        except ValueError as error:
            raise ValueError("tanggal_lahir harus berupa tanggal YYYY-MM-DD") from error
        if parsed.isoformat() != value:
            raise ValueError("tanggal_lahir harus berupa tanggal YYYY-MM-DD")
        return value

    @field_validator("nik")
    @classmethod
    def validate_nik(cls, value: str) -> str:
        if value and (len(value) != 16 or not value.isdigit()):
            raise ValueError("NIK harus terdiri dari tepat 16 digit angka")
        return value

    @field_validator("alergi", "riwayat_penyakit")
    @classmethod
    def trim_list_items(cls, values: list[str]) -> list[str]:
        return [value.strip() for value in values if value.strip()]


class AppointmentCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    pasien_id: str | None = Field(default=None, max_length=100)
    no_rm: str | None = Field(default=None, max_length=32)
    poli: str = Field(min_length=1, max_length=150)
    dokter: str = Field(min_length=1, max_length=150)
    tanggal: str | None = Field(default=None, min_length=10, max_length=10)
    jam_praktek: str = Field(default="09:00 - 12:00", max_length=50)
    tipe: str = Field(default="Rawat Jalan", max_length=80)
    keluhan: str = Field(default="", max_length=500)

    @field_validator("poli", "dokter", mode="before")
    @classmethod
    def trim_required_text(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value

    @field_validator("tanggal")
    @classmethod
    def validate_date(cls, value: str | None) -> str | None:
        if value is not None:
            try:
                parsed = date.fromisoformat(value)
            except ValueError as error:
                raise ValueError("tanggal harus berupa tanggal YYYY-MM-DD") from error
            if parsed.isoformat() != value:
                raise ValueError("tanggal harus berupa tanggal YYYY-MM-DD")
        return value

    @model_validator(mode="after")
    def require_patient_reference(self) -> "AppointmentCreate":
        if not self.no_rm and not self.pasien_id:
            raise ValueError("pasien_id atau no_rm wajib diisi")
        return self


def _encoded_list(values: list[str]) -> str:
    return json.dumps(values, ensure_ascii=False, separators=(",", ":"))


def _decode_list(value: str | None) -> list[str]:
    if not value:
        return []
    decoded = json.loads(value)
    if not isinstance(decoded, list) or any(not isinstance(item, str) for item in decoded):
        raise ValueError("Stored registry list has an invalid shape")
    return decoded


def _row_hash(data: dict[str, object]) -> str:
    encoded = json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def _patient_view(patient: Patient) -> dict[str, object]:
    result: dict[str, object] = {
        "id": patient.id or patient.no_rm,
        "no_rm": patient.no_rm,
        "nik": patient.nik or "",
        "nama": patient.nama,
        "tanggal_lahir": patient.tanggal_lahir,
        "jenis_kelamin": patient.jenis_kelamin,
        "alamat": patient.alamat,
        "no_hp": patient.no_hp or "-",
        "golongan_darah": patient.golongan_darah or "-",
        "penjamin": patient.penjamin or "Umum / Mandiri",
        "status": patient.status or "Rawat Jalan",
        "alergi": _decode_list(patient.alergi),
        "riwayat_penyakit": _decode_list(patient.riwayat_penyakit),
        "created_at": patient.created_at,
    }
    if patient.no_bpjs:
        result["no_bpjs"] = patient.no_bpjs
    return result


def _appointment_view(appointment: Appointment, patient: Patient) -> dict[str, object]:
    return {
        "id": appointment.id,
        "pasien_id": patient.id or patient.no_rm,
        "pasien_nama": appointment.pasien_nama or patient.nama,
        "no_rm": appointment.no_rm,
        "poli": appointment.poli,
        "dokter": appointment.dokter,
        "tanggal": appointment.tanggal,
        "jam_praktek": appointment.jam_praktek,
        "nomor_antrian": appointment.nomor_antrian,
        "status": appointment.status,
        "tipe": appointment.tipe,
        "created_at": appointment.created_at,
    }


def _queue_prefix(poli: str) -> str:
    normalized = poli.casefold()
    if "dalam" in normalized:
        return "PD"
    if "jantung" in normalized:
        return "JT"
    if "anak" in normalized:
        return "AN"
    return "Q"


def create_registry_router() -> APIRouter:
    router = APIRouter(
        prefix="/api/python/registry",
        tags=["patient-registry-pilot"],
        dependencies=[Depends(require_registry_staff)],
    )

    @router.get("/patients")
    def list_patients(
        request: Request,
        q: Annotated[str | None, Query(max_length=100)] = None,
        penjamin: Annotated[str | None, Query(max_length=100)] = None,
        status: Annotated[str | None, Query(max_length=80)] = None,
        page: Annotated[int, Query(ge=1)] = 1,
        limit: Annotated[int, Query(ge=1, le=100)] = 20,
    ) -> dict[str, object]:
        factory = request.app.state.session_factory
        with factory() as session:
            filters = []
            if q:
                query = f"%{q.strip()}%"
                filters.append(
                    or_(
                        Patient.nama.ilike(query),
                        Patient.no_rm.ilike(query),
                        Patient.nik.ilike(query),
                    )
                )
            if penjamin:
                filters.append(func.lower(Patient.penjamin) == penjamin.lower())
            if status:
                filters.append(func.lower(Patient.status) == status.lower())

            total = session.scalar(
                select(func.count()).select_from(Patient).where(*filters)
            ) or 0
            patients = session.scalars(
                select(Patient)
                .where(*filters)
                .order_by(Patient.created_at.desc(), Patient.no_rm)
                .offset((page - 1) * limit)
                .limit(limit)
            ).all()
        return {
            "success": True,
            "total": total,
            "page": page,
            "limit": limit,
            "totalPages": (total + limit - 1) // limit,
            "data": [_patient_view(patient) for patient in patients],
        }

    @router.post("/patients", status_code=201)
    def create_patient(
        payload: PatientCreate,
        request: Request,
    ) -> JSONResponse:
        factory = request.app.state.session_factory
        now = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace(
            "+00:00", "Z"
        )
        patient_data: dict[str, object] = {
            "id": f"p-{uuid.uuid4()}",
            "nik": payload.nik,
            "nama": payload.nama,
            "tanggal_lahir": payload.tanggal_lahir,
            "jenis_kelamin": payload.jenis_kelamin,
            "alamat": payload.alamat,
            "no_hp": payload.no_hp or "-",
            "golongan_darah": payload.golongan_darah or "-",
            "penjamin": payload.penjamin or "Umum / Mandiri",
            "no_bpjs": payload.no_bpjs,
            "status": "Rawat Jalan",
            "alergi": _encoded_list(payload.alergi),
            "riwayat_penyakit": _encoded_list(payload.riwayat_penyakit),
            "created_at": now,
            "updated_at": now,
        }

        try:
            with factory.begin() as session:
                for _ in range(25):
                    rm_date = datetime.now(timezone.utc).strftime("%y%m%d")
                    no_rm = f"RM-{rm_date}-{secrets.randbelow(9000) + 1000}"
                    if session.get(Patient, no_rm) is None:
                        break
                else:
                    return JSONResponse(
                        status_code=503,
                        content={
                            "success": False,
                            "code": "PATIENT_NUMBER_UNAVAILABLE",
                            "error": "Nomor rekam medis belum dapat diterbitkan.",
                        },
                    )

                patient_data["row_hash"] = _row_hash(
                    {"no_rm": no_rm, **patient_data}
                )
                patient = Patient(no_rm=no_rm, **patient_data)
                session.add(patient)
                session.flush()
                response_data = _patient_view(patient)
        except IntegrityError:
            return JSONResponse(
                status_code=409,
                content={
                    "success": False,
                    "error": "NIK atau No. RM tersebut sudah terdaftar dalam sistem.",
                },
            )

        return JSONResponse(
            status_code=201,
            content={
                "success": True,
                "message": "Pasien berhasil didaftarkan ke SIMK.",
                "data": response_data,
            },
        )

    @router.get("/appointments")
    def list_appointments(
        request: Request,
        poli: Annotated[str | None, Query(max_length=150)] = None,
        tanggal: Annotated[str | None, Query(max_length=10)] = None,
        status: Annotated[str | None, Query(max_length=80)] = None,
    ) -> dict[str, object]:
        if tanggal:
            try:
                date.fromisoformat(tanggal)
            except ValueError as error:
                raise HTTPException(status_code=422, detail="tanggal harus YYYY-MM-DD") from error

        filters = []
        if poli:
            filters.append(Appointment.poli.ilike(f"%{poli.strip()}%"))
        if tanggal:
            filters.append(Appointment.tanggal == tanggal)
        if status:
            filters.append(func.lower(Appointment.status) == status.lower())

        factory = request.app.state.session_factory
        with factory() as session:
            rows = session.execute(
                select(Appointment, Patient)
                .join(Patient, Patient.no_rm == Appointment.no_rm)
                .where(*filters)
                .order_by(Appointment.created_at.desc(), Appointment.id)
            ).all()
        appointments = [_appointment_view(appointment, patient) for appointment, patient in rows]
        return {"success": True, "total": len(appointments), "data": appointments}

    @router.post("/appointments", status_code=201)
    def create_appointment(
        payload: AppointmentCreate,
        request: Request,
    ) -> JSONResponse:
        factory = request.app.state.session_factory
        appointment_date = payload.tanggal or datetime.now(timezone.utc).date().isoformat()
        now = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace(
            "+00:00", "Z"
        )
        try:
            with factory.begin() as session:
                patient = None
                if payload.pasien_id:
                    patient = session.scalar(
                        select(Patient).where(
                            or_(
                                Patient.id == payload.pasien_id,
                                Patient.no_rm == payload.pasien_id,
                            )
                        )
                    )
                if payload.no_rm:
                    by_rm = session.get(Patient, payload.no_rm)
                    if patient is not None and by_rm is not None and patient.no_rm != by_rm.no_rm:
                        raise HTTPException(
                            status_code=422,
                            detail="pasien_id dan no_rm merujuk ke pasien yang berbeda.",
                        )
                    patient = by_rm or patient
                if patient is None:
                    return JSONResponse(
                        status_code=404,
                        content={
                            "success": False,
                            "error": "Pasien tidak ditemukan dalam database.",
                        },
                    )

                queue_count = session.scalar(
                    select(func.count())
                    .select_from(Appointment)
                    .where(
                        Appointment.tanggal == appointment_date,
                        Appointment.poli == payload.poli,
                    )
                ) or 0
                queue_number = f"{_queue_prefix(payload.poli)}-{queue_count + 1:03d}"
                appointment_data: dict[str, object] = {
                    "id": f"apt-{uuid.uuid4()}",
                    "no_rm": patient.no_rm,
                    "pasien_nama": patient.nama,
                    "poli": payload.poli,
                    "dokter": payload.dokter,
                    "tanggal": appointment_date,
                    "jam_praktek": payload.jam_praktek,
                    "nomor_antrian": queue_number,
                    "status": "Menunggu",
                    "tipe": payload.tipe,
                    "keluhan": payload.keluhan,
                    "created_at": now,
                    "updated_at": now,
                }
                appointment_data["row_hash"] = _row_hash(appointment_data)
                appointment = Appointment(**appointment_data)
                session.add(appointment)
                session.flush()
                response_data = _appointment_view(appointment, patient)
        except IntegrityError:
            return JSONResponse(
                status_code=409,
                content={
                    "success": False,
                    "code": "QUEUE_CONFLICT",
                    "error": "Nomor antrean berubah akibat pemesanan bersamaan. Silakan coba lagi.",
                },
            )

        return JSONResponse(
            status_code=201,
            content={
                "success": True,
                "message": f"Nomor antrian berhasil diterbitkan: {response_data['nomor_antrian']}",
                "data": response_data,
            },
        )

    return router
