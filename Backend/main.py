from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware
from contextlib import asynccontextmanager
import logging
import traceback
import uvicorn

from app.config import settings
from app.routers.auth import router as auth_router
from app.routers.employees import router as employees_router
from app.routers.attendance import router as attendance_router
from app.routers.enrollment import router as enrollment_router
from app.routers.leaves import router as leaves_router
from app.routers.settings import router as settings_router
from app.routers.notifications import router as notifications_router
from app.routers.activity_logs import router as activity_logs_router
from app.routers.documents import router as documents_router
from app.routers.daily_reports import router as daily_reports_router
from app.routers.profile import router as profile_router
from app.routers.reports import router as reports_router
from app.routers.user_notifications import router as user_notifications_router
from app.routers.corrections import router as corrections_router
from app.routers.policies import router as policies_router
from app.routers.reviews import router as reviews_router
from app.routers.payroll import router as payroll_router
from app.services.scheduler_service import start_scheduler, shutdown_scheduler
from app.services.face_service import face_service

# Configure logging
logging.basicConfig(
    level=logging.INFO if settings.DEBUG else logging.WARNING,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s"
)
logger = logging.getLogger("main")


class CatchAllMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        try:
            return await call_next(request)
        except Exception as exc:
            logger.error(f"Unhandled error: {request.method} {request.url.path}: {exc}")
            logger.error(traceback.format_exc())
            return JSONResponse(
                status_code=500,
                content={"detail": str(exc)},
            )


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Initializing AI Face Attendance Application...")
    start_scheduler()
    yield
    logger.info("Shutting down Application...")
    shutdown_scheduler()

app = FastAPI(
    title="AI Face Attendance System API",
    description="Backend API powered by SCRFD, ArcFace 512D Vector Embeddings, Geofencing, and Supabase",
    version="1.0.0",
    debug=settings.DEBUG,
    lifespan=lifespan
)

# Middleware order matters: CatchAll wraps everything, then CORS adds headers
app.add_middleware(CatchAllMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:8000"
    ],
    allow_origin_regex=r"https?://.*",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register API Routers
app.include_router(auth_router)
app.include_router(employees_router)
app.include_router(attendance_router)
app.include_router(enrollment_router)
app.include_router(leaves_router)
app.include_router(settings_router)
app.include_router(notifications_router)
app.include_router(activity_logs_router)
app.include_router(documents_router)
app.include_router(daily_reports_router)
app.include_router(profile_router)
app.include_router(reports_router)
app.include_router(user_notifications_router)
app.include_router(corrections_router)
app.include_router(policies_router)
app.include_router(reviews_router)
app.include_router(payroll_router)


@app.get("/")
def root():
    return {
        "service": "AI Face Attendance System API",
        "status": "online",
        "models": {
            "face_engine": face_service.describe(),
            "security": "Multi-Signal Anti-Spoofing",
            "geofencing": "Enabled (soft — notifications)"
        }
    }

@app.get("/api/health")
def health_check():
    engine = face_service.describe()
    return {"status": "healthy" if engine["loaded"] else "degraded", "face_engine": engine}

if __name__ == "__main__":
    uvicorn.run("main:app", host="0.0.0.0", port=settings.PORT, reload=settings.DEBUG)
