"""Recompute every stored face embedding with the currently configured face model.

Embeddings from different InsightFace packs live in different vector spaces and never
match each other. Run this after changing FACE_MODEL, or after the model pack is repaired.
It reuses the enrollment photos kept in the 'enrolled-faces' bucket, so nobody re-enrolls.

    venv/Scripts/python.exe scripts/reembed_faces.py --dry-run
    venv/Scripts/python.exe scripts/reembed_faces.py

Nothing is written unless every photo produces a face. The old vectors are saved to
backups/ first (git-ignored: they are biometric data).
"""
import argparse
import collections
import datetime
import json
import sys
from pathlib import Path

import numpy as np

BACKEND = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND))

from app.db.supabase_client import get_supabase_client  # noqa: E402
from app.services.face_service import face_service  # noqa: E402

BUCKET = "enrolled-faces"


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--dry-run", action="store_true", help="compute and report, write nothing")
    args = parser.parse_args()

    if face_service.app is None:
        sys.exit(f"Face engine not loaded: {face_service.load_error}")
    print(f"Active face model: {face_service.describe()}")

    client = get_supabase_client()
    rows = client.table("face_embeddings").select("id, user_id, image_url, embedding, quality_score").execute().data or []
    codes = {p["id"]: p.get("employee_code") or p["id"]
             for p in client.table("profiles").select("id, employee_code").execute().data or []}
    print(f"Stored embeddings: {len(rows)}")

    # Compute everything first, so a single bad photo can't leave a person half-migrated.
    results, problems = [], []
    for row in rows:
        if not row.get("image_url"):
            problems.append(f"{codes.get(row['user_id'])}: row {row['id']} has no stored photo")
            continue
        try:
            res = face_service.process_image(client.storage.from_(BUCKET).download(row["image_url"]))
        except Exception as e:
            problems.append(f"{codes.get(row['user_id'])}: {row['image_url']}: {e}")
            continue
        if not res.get("face_detected"):
            problems.append(f"{codes.get(row['user_id'])}: no face found in {row['image_url']}")
            continue
        results.append((row, res))

    if problems:
        print("\nNot changing anything; these need re-enrollment from the dashboard instead:")
        for p in problems:
            print("  -", p)
        sys.exit(1)

    # Same person, six poses: the new vectors should agree with each other.
    by_user = collections.defaultdict(list)
    for row, res in results:
        by_user[row["user_id"]].append(np.array(res["embedding"], dtype=np.float32))
    for uid, vecs in by_user.items():
        sims = [float(vecs[i] @ vecs[j]) for i in range(len(vecs)) for j in range(i + 1, len(vecs))]
        if sims:
            print(f"  {codes.get(uid)}: {len(vecs)} photos, pose-to-pose similarity "
                  f"min {min(sims):.3f} / mean {np.mean(sims):.3f}")

    if args.dry_run:
        print("\nDry run: nothing written.")
        return

    backup_dir = BACKEND / "backups"
    backup_dir.mkdir(exist_ok=True)
    stamp = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    backup = backup_dir / f"face_embeddings_{stamp}.json"
    backup.write_text(json.dumps(
        [{k: r[k] for k in ("id", "user_id", "image_url", "embedding", "quality_score")} for r, _ in results]
    ), encoding="utf-8")
    print(f"\nBacked up {len(results)} old embeddings to {backup}")

    for row, res in results:
        client.table("face_embeddings").update(
            {"embedding": res["embedding"], "quality_score": res["quality_score"]}
        ).eq("id", row["id"]).execute()
    print(f"Updated {len(results)} embeddings with {face_service.model_name}.")


if __name__ == "__main__":
    main()
