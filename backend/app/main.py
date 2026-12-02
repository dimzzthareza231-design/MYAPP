from time import monotonic

from fastapi import FastAPI
from pydantic import BaseModel

app = FastAPI(title="MYITARU Python API", version="0.1.0")
started_at = monotonic()


class HealthResponse(BaseModel):
    status: str
    service: str
    version: str
    uptime_seconds: int


@app.get("/healthz", response_model=HealthResponse, tags=["operations"])
def healthz() -> HealthResponse:
    return HealthResponse(
        status="ok",
        service="myitaru-python-api",
        version=app.version,
        uptime_seconds=max(0, int(monotonic() - started_at)),
    )
