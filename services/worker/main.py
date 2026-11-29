"""Worker service: `uvicorn main:app`. Outbound-only; the HTTP server exists for health checks."""
import logging
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, Response

load_dotenv(Path(__file__).resolve().parents[2] / ".env" if len(Path(__file__).resolve().parents) > 2 else ".env")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
logging.getLogger("httpx").setLevel(logging.WARNING)

from jobs.runner import loop, tick_loop  # noqa: E402

state: dict = {"last_poll": 0.0}


@asynccontextmanager
async def lifespan(_: FastAPI):
    stop = threading.Event()
    threads = [threading.Thread(target=loop, args=(stop, state), daemon=True), threading.Thread(target=tick_loop, args=(stop,), daemon=True)]
    for t in threads:
        t.start()
    yield
    stop.set()


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


@app.get("/health")
def health(r: Response):
    age = time.time() - state["last_poll"]
    # A parse can take a while on CPU, so allow a generous gap.
    ok = age < 180
    r.status_code = 200 if ok else 503
    return {"ok": ok}
