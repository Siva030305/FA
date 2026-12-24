import os
import shutil
import zipfile
from pathlib import Path

import cv2
import numpy as np
import logging
from app.config import settings

logger = logging.getLogger("face_service")

INSIGHTFACE_ROOT = Path.home() / ".insightface"


class FaceEngineUnavailable(RuntimeError):
    """No face model is loaded. Raised instead of returning made-up detections or embeddings."""


def _repair_model_dir(model_dir: Path) -> bool:
    """Make sure a model pack's .onnx files sit directly in model_dir and are complete.

    InsightFace unpacks <name>.zip into models/<name>/, but antelopev2.zip carries its own
    top-level folder, so the files land in models/<name>/<name>/ where FaceAnalysis can't
    see them. An interrupted unpack leaves truncated files, and InsightFace never retries
    because it skips the download whenever the folder already exists.

    Returns True if anything was changed.
    """
    zip_path = model_dir.parent / f"{model_dir.name}.zip"
    nested = model_dir / model_dir.name
    present = {f.name: f.stat().st_size for f in model_dir.glob("*.onnx")} if model_dir.is_dir() else {}
    changed = False

    if zip_path.is_file():
        try:
            with zipfile.ZipFile(zip_path) as zf:
                entries = [i for i in zf.infolist() if i.filename.endswith(".onnx")]
                model_dir.mkdir(parents=True, exist_ok=True)
                for info in entries:
                    target = model_dir / Path(info.filename).name
                    if present.get(target.name) == info.file_size:
                        continue
                    stray = nested / target.name
                    if stray.is_file() and stray.stat().st_size == info.file_size:
                        os.replace(stray, target)
                    else:
                        part = target.with_name(target.name + ".part")
                        with zf.open(info) as src, open(part, "wb") as dst:
                            shutil.copyfileobj(src, dst, 1024 * 1024)
                        os.replace(part, target)
                    logger.warning(f"Repaired face model file {target}")
                    changed = True
        except zipfile.BadZipFile:
            # A half-downloaded zip: clear it out so InsightFace downloads the pack again.
            logger.warning(f"{zip_path} is corrupt; removing it and {model_dir} to force a fresh download")
            zip_path.unlink(missing_ok=True)
            shutil.rmtree(model_dir, ignore_errors=True)
            return True
    elif not present and nested.is_dir():
        for f in nested.glob("*.onnx"):
            os.replace(f, model_dir / f.name)
            changed = True

    if nested.is_dir() and any(model_dir.glob("*.onnx")):
        shutil.rmtree(nested, ignore_errors=True)
        changed = True

    # An empty folder with no zip blocks InsightFace's download step forever.
    if model_dir.is_dir() and not any(model_dir.rglob("*.onnx")) and not zip_path.exists():
        shutil.rmtree(model_dir, ignore_errors=True)
        changed = True

    return changed


ORT_BUILDS = ("onnxruntime", "onnxruntime-gpu", "onnxruntime-directml")
DEVICE_LABELS = {
    "CUDAExecutionProvider": "GPU (CUDA)",
    "DmlExecutionProvider": "GPU (DirectML)",
    "CPUExecutionProvider": "CPU",
}


def _installed_ort_builds() -> list:
    """The ONNX Runtime packages in this environment. More than one means they have
    overwritten each other's files: insightface depends on the CPU build, so reinstalling
    requirements brings it back next to a GPU build."""
    from importlib import metadata
    found = []
    for dist in ORT_BUILDS:
        try:
            metadata.version(dist)
            found.append(dist)
        except metadata.PackageNotFoundError:
            pass
    return found


def _select_providers() -> list:
    """Fastest backend available: CUDA, then DirectML, then CPU (FACE_DEVICE=cpu forces CPU).

    A model gives the same embeddings on any device, so changing device never needs re-embedding.
    """
    import onnxruntime as ort
    if settings.FACE_DEVICE == "cpu":
        return ["CPUExecutionProvider"]
    available = ort.get_available_providers()
    if "CUDAExecutionProvider" in available:
        return ["CUDAExecutionProvider", "CPUExecutionProvider"]
    if "DmlExecutionProvider" in available:
        # On laptops with integrated + discrete graphics, DirectML adapter 0 is usually the
        # integrated chip (4-5x slower here). Ask for the high-performance GPU, not an index.
        dml = {"performance_preference": "high_performance", "device_filter": "gpu"}
        return [("DmlExecutionProvider", dml), "CPUExecutionProvider"]
    return ["CPUExecutionProvider"]


class FaceService:
    def __init__(self):
        self.app = None
        self.model_name = None
        self.load_error = None
        self._init_insightface()

    def _init_insightface(self):
        """Load the configured InsightFace pack (FACE_MODEL, antelopev2 by default).

        There is deliberately no fallback to a different pack: each pack produces its own
        embedding space, so enrolling or matching with a substitute model silently breaks
        every stored face. If the configured pack can't load, face features report why.
        """
        name = settings.FACE_MODEL
        try:
            from insightface.app import FaceAnalysis
        except Exception as e:
            self.load_error = f"InsightFace is not installed in this Python environment ({e})"
            logger.error(self.load_error)
            return

        model_dir = INSIGHTFACE_ROOT / "models" / name
        builds = _installed_ort_builds()
        if len(builds) > 1:
            logger.error(f"Several ONNX Runtime builds are installed ({', '.join(builds)}) and overwrite "
                         f"each other. Uninstall all of them, then install only the one you want.")
        providers = _select_providers()
        on_cpu = providers == ["CPUExecutionProvider"]

        def build():
            app = FaceAnalysis(name=name, allowed_modules=["detection", "recognition"], providers=providers)
            # ctx_id < 0 makes InsightFace pin every model to the CPU; 0 keeps the providers above.
            app.prepare(ctx_id=-1 if on_cpu else 0, det_size=(640, 640))
            return app

        try:
            _repair_model_dir(model_dir)
            try:
                self.app = build()
            except Exception:
                # On a fresh install InsightFace has only just downloaded and unpacked the
                # pack, nested one folder too deep for antelopev2. Repair once and retry.
                if not _repair_model_dir(model_dir):
                    raise
                self.app = build()
            self.model_name = name
            self._warm_up()
            logger.info(f"Face model '{name}' loaded: {self.describe()}")
        except Exception as e:
            self.app = None
            self.load_error = (
                f"Face model '{name}' failed to load from {model_dir} ({type(e).__name__}: {e}). "
                f"Delete that folder and {model_dir.name}.zip next to it to force a fresh download, "
                f"then restart the backend."
            )
            logger.error(self.load_error)

    def _warm_up(self):
        """Run the detector and recognizer once now. A GPU's first inference pays for start-up
        and kernel compilation, which would otherwise land on the first check-in of the day."""
        try:
            self.app.get(np.zeros((480, 640, 3), np.uint8))
            self.app.models["recognition"].get_feat(np.zeros((112, 112, 3), np.uint8))
        except Exception as e:
            logger.warning(f"Face model warm-up skipped: {e}")

    def describe(self) -> dict:
        """What is actually loaded and where it runs, for health checks."""
        if self.app is None:
            return {"loaded": False, "model": settings.FACE_MODEL, "error": self.load_error}

        def device(model):
            session = getattr(model, "session", None)
            provider = session.get_providers()[0] if session else "unknown"
            return DEVICE_LABELS.get(provider, provider)

        det, rec = self.app.models["detection"], self.app.models["recognition"]
        info = {
            "loaded": True,
            "model": self.model_name,
            "device": device(det) if device(det) == device(rec) else f"detector {device(det)}, recognizer {device(rec)}",
            "detector": Path(det.model_file).name,
            "recognizer": Path(rec.model_file).name,
        }
        builds = _installed_ort_builds()
        if len(builds) > 1:
            info["warning"] = f"Conflicting ONNX Runtime builds installed: {', '.join(builds)}"
        return info

    def compute_quality_score(self, img_bgr: np.ndarray, bbox: list = None) -> float:
        if bbox is not None and len(bbox) == 4:
            x1, y1, x2, y2 = [int(v) for v in bbox]
            h, w = img_bgr.shape[:2]
            x1, y1 = max(0, x1), max(0, y1)
            x2, y2 = min(w, x2), min(h, y2)
            face_crop = img_bgr[y1:y2, x1:x2]
            if face_crop.size > 0:
                img_bgr = face_crop

        gray = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY)
        variance = cv2.Laplacian(gray, cv2.CV_64F).var()
        sharpness_score = min(1.0, variance / 200.0)

        mean_brightness = np.mean(gray)
        brightness_score = 1.0 if (50 <= mean_brightness <= 200) else 0.5

        quality = 0.7 * sharpness_score + 0.3 * brightness_score
        return float(round(quality, 3))

    def compute_liveness_score(self, img_bgr: np.ndarray, bbox: list = None) -> dict:
        """
        Multi-signal anti-spoofing analysis.
        Detects phone/tablet screens via moiré patterns, color gamut limits,
        specular reflections, and micro-texture uniformity.
        Returns dict with score, is_spoofed flag, and breakdown.
        """
        if bbox is not None and len(bbox) == 4:
            x1, y1, x2, y2 = [int(v) for v in bbox]
            h, w = img_bgr.shape[:2]
            x1, y1 = max(0, x1), max(0, y1)
            x2, y2 = min(w, x2), min(h, y2)
            face_crop = img_bgr[y1:y2, x1:x2]
            if face_crop.size > 0:
                img_bgr = face_crop

        gray = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY)
        signals = {}

        # 1. Texture micro-pattern analysis (Laplacian variance)
        laplacian_var = cv2.Laplacian(gray, cv2.CV_64F).var()
        texture_score = min(1.0, max(0.0, laplacian_var / 250.0))
        signals['texture'] = round(texture_score, 3)

        # 2. Moiré pattern detection (screens produce periodic banding in FFT)
        f = np.fft.fft2(gray)
        fshift = np.fft.fftshift(f)
        mag = 20 * np.log(np.abs(fshift) + 1e-7)
        h, w = gray.shape
        cy, cx = h // 2, w // 2

        center_region = mag[max(0, cy - 15):cy + 15, max(0, cx - 15):cx + 15]
        mid_band = mag[max(0, cy - 60):cy + 60, max(0, cx - 60):cx + 60]
        center_energy = float(np.mean(center_region))
        mid_energy = float(np.mean(mid_band))
        overall_energy = float(np.mean(mag))

        ratio = center_energy / (overall_energy + 1e-5)
        moire_indicator = mid_energy / (overall_energy + 1e-5)
        moire_score = 1.0 if (1.1 <= ratio <= 2.5 and moire_indicator < 1.6) else 0.4
        signals['moire'] = round(moire_score, 3)

        # 3. Color gamut analysis (screens have limited chromatic range)
        ycrcb = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2YCrCb)
        cr_std = float(np.std(ycrcb[:, :, 1]))
        cb_std = float(np.std(ycrcb[:, :, 2]))
        chroma_range = cr_std + cb_std
        color_score = min(1.0, chroma_range / 35.0)
        signals['color_gamut'] = round(color_score, 3)

        # 4. Specular reflection detection (screens produce bright hotspots)
        hsv = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2HSV)
        v_channel = hsv[:, :, 2]
        bright_pct = float(np.sum(v_channel > 240)) / (v_channel.size + 1e-5)
        reflection_score = 0.4 if bright_pct > 0.03 else 1.0
        signals['reflection'] = round(reflection_score, 3)

        # 5. Local Binary Pattern uniformity (screens have unnaturally uniform texture)
        def lbp_uniformity(gray_img):
            rows, cols = gray_img.shape
            if rows < 3 or cols < 3:
                return 0.5
            lbp = np.zeros_like(gray_img, dtype=np.uint8)
            for dy, dx, bit in [(-1, -1, 0), (-1, 0, 1), (-1, 1, 2), (0, 1, 3),
                                (1, 1, 4), (1, 0, 5), (1, -1, 6), (0, -1, 7)]:
                shifted = gray_img[1 + dy:rows - 1 + dy, 1 + dx:cols - 1 + dx]
                center = gray_img[1:rows - 1, 1:cols - 1]
                lbp[1:rows - 1, 1:cols - 1] |= ((shifted >= center).astype(np.uint8) << bit)
            hist, _ = np.histogram(lbp.ravel(), bins=256, range=(0, 256))
            hist = hist.astype(np.float32) / (hist.sum() + 1e-7)
            entropy = -np.sum(hist * np.log2(hist + 1e-7))
            return float(entropy)

        gray_resized = cv2.resize(gray, (128, 128))
        lbp_entropy = lbp_uniformity(gray_resized)
        lbp_score = min(1.0, lbp_entropy / 7.0) if lbp_entropy > 3.0 else 0.35
        signals['lbp_texture'] = round(lbp_score, 3)

        # 6. Edge density analysis (real faces have natural gradients, screens have sharp pixel edges)
        edges = cv2.Canny(gray, 50, 150)
        edge_density = float(np.sum(edges > 0)) / (edges.size + 1e-5)
        edge_score = 1.0 if 0.02 < edge_density < 0.25 else 0.45
        signals['edge_density'] = round(edge_score, 3)

        # Weighted combination
        weights = {
            'texture': 0.20,
            'moire': 0.20,
            'color_gamut': 0.15,
            'reflection': 0.15,
            'lbp_texture': 0.15,
            'edge_density': 0.15,
        }
        liveness = sum(signals[k] * weights[k] for k in weights)
        liveness = float(round(min(1.0, max(0.0, liveness)), 3))

        is_spoofed = liveness < 0.50
        spoofing_confidence = round(1.0 - liveness, 3) if is_spoofed else 0.0

        return {
            'liveness_score': liveness,
            'is_spoofed': is_spoofed,
            'spoofing_confidence': spoofing_confidence,
            'signals': signals,
        }

    def process_image(self, image_bytes: bytes) -> dict:
        """Full pipeline: SCRFD detection → anti-spoofing signals → ArcFace embedding."""
        nparr = np.frombuffer(image_bytes, np.uint8)
        img_bgr = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        if img_bgr is None:
            raise ValueError("Invalid image file: Failed to decode image bytes")

        if self.app is None:
            raise FaceEngineUnavailable(self.load_error or "Face recognition engine is not loaded")

        faces = self.app.get(img_bgr)
        if not faces:
            return {
                "face_detected": False,
                "error": "No face detected in the image. Please face the camera directly.",
            }

        face = max(faces, key=lambda f: (f.bbox[2] - f.bbox[0]) * (f.bbox[3] - f.bbox[1]))
        bbox = face.bbox.tolist()
        raw_embedding = face.embedding
        norm = np.linalg.norm(raw_embedding)
        normalized_embedding = (raw_embedding / norm).tolist() if norm > 0 else raw_embedding.tolist()

        quality = self.compute_quality_score(img_bgr, bbox)
        liveness_result = self.compute_liveness_score(img_bgr, bbox)

        return {
            "face_detected": True,
            "bbox": bbox,
            "quality_score": quality,
            "liveness_score": liveness_result['liveness_score'],
            "is_spoofed": liveness_result['is_spoofed'],
            "spoofing_confidence": liveness_result['spoofing_confidence'],
            "anti_spoofing_signals": liveness_result['signals'],
            "embedding": normalized_embedding,
        }


face_service = FaceService()
