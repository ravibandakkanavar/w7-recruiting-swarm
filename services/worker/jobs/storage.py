import os
import pathlib
from urllib.parse import quote

import httpx


def read_resume(path: str) -> bytes:
    url = os.environ.get("SUPABASE_URL")
    if url:
        key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
        bucket = os.environ.get("RESUME_BUCKET", "resumes")
        r = httpx.get(f"{url}/storage/v1/object/{bucket}/{quote(path)}", headers={"Authorization": f"Bearer {key}", "apikey": key}, timeout=30)
        r.raise_for_status()
        return r.content
    base = pathlib.Path(os.environ.get("LOCAL_STORAGE_DIR") or pathlib.Path(__file__).resolve().parents[3] / ".local/storage").resolve()
    f = (base / path).resolve()
    if not f.is_relative_to(base):
        raise ValueError("path escapes storage directory")
    return f.read_bytes()
