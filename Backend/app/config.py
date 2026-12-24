import os
from pathlib import Path
from dotenv import load_dotenv

# Load .env file from Backend directory
BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

class Settings:
    SUPABASE_URL: str = os.getenv("SUPABASE_URL", "")
    SUPABASE_SERVICE_ROLE_KEY: str = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
    FOUNDER_SETUP_CODE: str = os.getenv("FOUNDER_SETUP_CODE", "")
    PORT: int = int(os.getenv("PORT", 8000))
    DEBUG: bool = os.getenv("DEBUG", "False").lower() in ("true", "1", "yes")
    # InsightFace pack. Changing it puts stored faces in a different embedding space:
    # run scripts/reembed_faces.py afterwards.
    FACE_MODEL: str = os.getenv("FACE_MODEL", "antelopev2")
    # "auto": run face models on a GPU when the installed ONNX Runtime build supports one
    # (onnxruntime-gpu for CUDA, onnxruntime-directml on Windows), otherwise CPU. "cpu": always CPU.
    FACE_DEVICE: str = os.getenv("FACE_DEVICE", "auto").strip().lower()

    MODELS_DIR: Path = BASE_DIR / "models"

settings = Settings()
