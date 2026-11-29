"""Postgres-backed queue consumer. Claims with SKIP LOCKED; a lock older than 10 minutes is reclaimed (crash recovery)."""
import logging
import os
import threading
import time

import httpx
import psycopg

from parser.pdf import UnreadablePdf

from .handlers import HANDLERS, on_final_failure

log = logging.getLogger("worker")
CLAIM = """
UPDATE queue_jobs SET status='running', locked_at=now(), attempts=attempts+1, updated_at=now()
WHERE id = (SELECT id FROM queue_jobs WHERE kind LIKE 'worker.%%'
  AND ((status='queued' AND run_after<=now()) OR (status='running' AND locked_at < now()-interval '10 minutes'))
  ORDER BY run_after, id FOR UPDATE SKIP LOCKED LIMIT 1)
RETURNING id, org_id, kind, payload, attempts, max_attempts"""


def connect():
    # prepare_threshold=None: Supabase's transaction pooler cannot keep prepared statements
    return psycopg.connect(os.environ["DATABASE_URL"], prepare_threshold=None, autocommit=True, connect_timeout=15)


def run_one(conn) -> bool:
    job = conn.execute(CLAIM).fetchone()
    if not job:
        return False
    jid, org, kind, payload, attempts, max_attempts = job
    try:
        if attempts > max_attempts:
            raise UnreadablePdf("Worker stopped repeatedly while running this job")
        with conn.transaction():
            HANDLERS[kind](conn, org, payload)
            conn.execute("UPDATE queue_jobs SET status='done',updated_at=now(),last_error=NULL WHERE id=%s", (jid,))
        log.info("done %s #%s", kind, jid)
    except psycopg.OperationalError:
        raise
    except Exception as e:
        final = isinstance(e, (UnreadablePdf, KeyError)) or attempts >= max_attempts
        # Exception text may echo resume content, so only our own messages are shown/stored verbatim.
        msg = str(e) if isinstance(e, UnreadablePdf) else f"{kind.split('.')[1]} failed ({type(e).__name__})"
        log.warning("%s #%s attempt %s: %s", kind, jid, attempts, msg, exc_info=not isinstance(e, UnreadablePdf))
        with conn.transaction():
            conn.execute("UPDATE queue_jobs SET status=%s,last_error=%s,run_after=now()+make_interval(secs=>%s),updated_at=now() WHERE id=%s",
                         ("failed" if final else "queued", msg, 15 * 2 ** attempts, jid))
            if final:
                on_final_failure(conn, org, kind, payload, msg)
    return True


def loop(stop: threading.Event, state: dict):
    while not stop.is_set():
        try:
            with connect() as conn:
                while not stop.is_set():
                    state["last_poll"] = time.time()
                    if not run_one(conn):
                        stop.wait(float(os.environ.get("POLL_SECONDS", "2")))
        except psycopg.Error as e:
            log.warning("database unavailable, retrying: %s", type(e).__name__)
            stop.wait(5)


def tick_loop(stop: threading.Event):
    """Ask the web app to run web.* jobs (LLM drafts) and due reminders."""
    url, secret = os.environ.get("WEB_URL"), os.environ.get("WORKER_SHARED_SECRET")
    if not url or not secret:
        log.warning("WEB_URL/WORKER_SHARED_SECRET not set: drafts and reminders will not be triggered")
        return
    while not stop.is_set():
        try:
            r = httpx.post(f"{url}/api/internal/tick", headers={"Authorization": f"Bearer {secret}"}, timeout=60)
            if r.status_code != 200:
                log.warning("tick returned %s", r.status_code)
        except httpx.HTTPError as e:
            log.warning("tick failed: %s", type(e).__name__)
        stop.wait(float(os.environ.get("TICK_SECONDS", "20")))
