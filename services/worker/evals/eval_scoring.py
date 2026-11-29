"""Ranking quality: NDCG@5 and Spearman of fit score vs relevance labels (2 good, 1 ok, 0 bad), per JD.
Labels are by a stated rule on ground-truth fixtures, NOT by the model: see RULE. They are a sanity check, not human judgement."""
import json
import math
import pathlib
from datetime import date

from scipy.stats import spearmanr

from parser.pdf import extract_text
from parser.pipeline import parse_text
from scoring.embed import embed
from scoring.score import candidate_text, fit, job_text

RULE = "good: right track and >=half of must-haves; ok: right track, or >=half of must-haves; bad: otherwise"
JDS = [
    ("backend", "Backend Engineer", "Design and run backend services and APIs on AWS. Own reliability, data modelling and deployment.", ["Python", "PostgreSQL", "Docker", "AWS"], 3),
    ("frontend", "Frontend Engineer", "Build accessible web interfaces and a design system with a product team. Test and ship weekly.", ["TypeScript", "React", "Next.js", "CSS"], 3),
    ("data", "Data Scientist", "Build predictive models and pipelines, run experiments and explain findings to stakeholders.", ["Python", "SQL", "Pandas", "PyTorch"], 2),
    ("sales", "Account Executive", "Run the full sales cycle with mid-market customers, forecast accurately and grow accounts.", ["Salesforce", "Negotiation", "CRM", "Forecasting"], 2),
]
root = pathlib.Path(__file__).resolve().parents[3] / "fixtures/resumes"
cands = []
for f in sorted(root.glob("*/*.json")):
    p = parse_text(extract_text(f.with_suffix(".pdf").read_bytes())[0], today=date(2026, 10, 1))
    d = p.model_dump()
    cands.append((f.stem.split("_")[1], json.loads(f.read_text())["skills"], d, embed(candidate_text(d["skills"], d["experience"], d["years_exp"]))))


def dcg(r):
    return sum((2**x - 1) / math.log2(i + 2) for i, x in enumerate(r))


out = {"rule": RULE, "n_candidates": len(cands), "jds": {}}
for track, title, desc, must, years in JDS:
    je = embed(job_text(title, desc, must))
    rows = []
    for t, gt, d, e in cands:
        sim = sum(a * b for a, b in zip(je, e, strict=True))
        half = len(set(must) & set(gt)) >= len(must) / 2
        rel = 2 if t == track and half else 1 if t == track or half else 0
        rows.append((rel, fit(sim, d["skills"], must, d["years_exp"], years)[0], sim))
    res = {}
    for name, k in (("blended", 1), ("cosine_only", 2)):
        ranked = [r[0] for r in sorted(rows, key=lambda r: -r[k])]
        res[name] = {"ndcg@5": round(dcg(ranked[:5]) / dcg(sorted((r[0] for r in rows), reverse=True)[:5]), 3), "spearman": round(float(spearmanr([r[0] for r in rows], [r[k] for r in rows])[0]), 3)}
    res["scores_by_label"] = {n: [round(min(x), 2), round(max(x), 2)] for n, v in (("bad", 0), ("ok", 1), ("good", 2)) if (x := [r[1] for r in rows if r[0] == v])}
    out["jds"][track] = res
    print(track, json.dumps(res))
for k in ("blended", "cosine_only"):
    out[k] = {m: round(sum(j[k][m] for j in out["jds"].values()) / len(JDS), 3) for m in ("ndcg@5", "spearman")}
    print(k, out[k])
(pathlib.Path(__file__).parent / "scoring.json").write_text(json.dumps(out, indent=1))
