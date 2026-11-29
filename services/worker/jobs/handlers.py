"""Agents that run in the worker. Each handler is idempotent: a retried job must be harmless."""
import logging

from psycopg.types.json import Jsonb

from parser.pipeline import parse_pdf
from scoring.embed import embed
from scoring.score import candidate_text, fit, job_text

from .storage import read_resume

log = logging.getLogger("worker")


def event(conn, app_id, actor, type_, payload=None):
    conn.execute("INSERT INTO events_log(application_id,actor,type,payload) VALUES (%s,%s,%s,%s)", (app_id, actor, type_, Jsonb(payload or {})))


def enqueue(conn, org, kind, payload, dedupe=None):
    conn.execute("INSERT INTO queue_jobs(org_id,kind,payload,dedupe_key) VALUES (%s,%s,%s,%s) ON CONFLICT DO NOTHING", (org, kind, Jsonb(payload), dedupe))


def vec(v):
    return "[" + ",".join(f"{x:.7f}" for x in v) + "]"


def parse_resume(conn, org, payload):
    cid = payload["candidate_id"]
    row = conn.execute("SELECT resume_path FROM candidates WHERE id=%s AND org_id=%s", (cid, org)).fetchone()
    if not row:
        return  # deleted meanwhile
    profile, text = parse_pdf(read_resume(row[0]))
    d = profile.model_dump()
    conn.execute(
        """UPDATE candidates SET name=%s,email=%s,phone=%s,location=%s,skills=%s,years_exp=%s,education=%s,experience=%s,
           resume_text=%s,parse_confidence=%s,embedding=NULL,updated_at=now() WHERE id=%s AND org_id=%s""",
        (d["name"], d["email"], d["phone"], d["location"], d["skills"], d["years_exp"], Jsonb(d["education"]), Jsonb(d["experience"]),
         text, d["confidence"], cid, org))
    for (aid,) in conn.execute("UPDATE applications SET stage='parsed',last_error=NULL,updated_at=now() WHERE candidate_id=%s AND org_id=%s AND stage='new' RETURNING id", (cid, org)).fetchall():
        event(conn, aid, "parser", "parsed", {"confidence": d["confidence"], "skills": len(d["skills"])})
    enqueue(conn, org, "worker.embed_candidate", {"candidate_id": cid}, f"embed_candidate:{cid}")


def embed_candidate(conn, org, payload):
    cid = payload["candidate_id"]
    row = conn.execute("SELECT skills,experience,years_exp FROM candidates WHERE id=%s AND org_id=%s", (cid, org)).fetchone()
    if not row:
        return
    conn.execute("UPDATE candidates SET embedding=%s::vector WHERE id=%s", (vec(embed(candidate_text(*row))), cid))
    for (aid,) in conn.execute("SELECT id FROM applications WHERE candidate_id=%s AND org_id=%s", (cid, org)).fetchall():
        enqueue(conn, org, "worker.score", {"application_id": str(aid)}, f"score:{aid}")


def embed_job(conn, org, payload):
    jid = payload["job_id"]
    row = conn.execute("SELECT title,description,must_have_skills FROM jobs WHERE id=%s AND org_id=%s", (jid, org)).fetchone()
    if not row:
        return
    conn.execute("UPDATE jobs SET embedding=%s::vector WHERE id=%s", (vec(embed(job_text(*row))), jid))
    for (aid,) in conn.execute("SELECT id FROM applications WHERE job_id=%s AND org_id=%s", (jid, org)).fetchall():
        enqueue(conn, org, "worker.score", {"application_id": str(aid)}, f"score:{aid}")


def score(conn, org, payload):
    aid = payload["application_id"]
    row = conn.execute(
        """SELECT 1-(c.embedding <=> j.embedding), c.skills, j.must_have_skills, c.years_exp, j.min_years_exp, j.draft_threshold
           FROM applications a JOIN candidates c ON c.id=a.candidate_id JOIN jobs j ON j.id=a.job_id
           WHERE a.id=%s AND a.org_id=%s AND c.embedding IS NOT NULL AND j.embedding IS NOT NULL""", (aid, org)).fetchone()
    if not row:
        return  # the other side's embed job will enqueue scoring again
    s, breakdown = fit(*row[:5])
    from_parsed = conn.execute("SELECT stage FROM applications WHERE id=%s FOR UPDATE", (aid,)).fetchone()[0] in ("new", "parsed")
    conn.execute("UPDATE applications SET fit_score=%s,score_breakdown=%s,last_error=NULL,stage=CASE WHEN stage IN ('new','parsed') THEN 'scored' ELSE stage END,updated_at=now() WHERE id=%s",
                 (s, Jsonb(breakdown), aid))
    event(conn, aid, "scorer", "scored", {"fit_score": s})
    if from_parsed and s >= float(row[5]):
        enqueue(conn, org, "web.draft_outreach", {"application_id": str(aid)}, f"draft:{aid}")


HANDLERS = {"worker.parse_resume": parse_resume, "worker.embed_candidate": embed_candidate, "worker.embed_job": embed_job, "worker.score": score}


def on_final_failure(conn, org, kind, payload, message):
    """Surface a dead job on the affected cards."""
    if "application_id" in payload:
        where, val = "id", payload["application_id"]
    elif "candidate_id" in payload:
        where, val = "candidate_id", payload["candidate_id"]
    else:
        where, val = "job_id", payload["job_id"]
    for (aid,) in conn.execute(f"UPDATE applications SET last_error=%s,updated_at=now() WHERE {where}=%s AND org_id=%s RETURNING id", (message, val, org)).fetchall():
        event(conn, aid, kind.split(".")[1], "failed", {"error": message})
