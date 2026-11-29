"""Per-field parser evaluation on synthetic fixtures. Usage: python -m evals.eval_parser dev|holdout"""
import json
import pathlib
import re
import sys
from datetime import date

from parser.pdf import extract_text
from parser.pipeline import parse_text

split = sys.argv[1]
root = pathlib.Path(__file__).resolve().parents[3] / "fixtures/resumes" / split
n = lambda s: re.sub(r"[^a-z0-9+#]", "", (s or "").lower())  # noqa: E731
cases = [(json.loads(p.read_text()), extract_text(p.with_suffix(".pdf").read_bytes())[0], p.stem) for p in sorted(root.glob("*.json"))]


def run(**kw):
    single = {k: 0 for k in ["name", "email", "phone", "location", "years_exp", "degree", "university"]}
    multi = {k: [0, 0, 0] for k in ["skills", "titles", "companies"]}
    misses = []
    for gt, text, stem in cases:
        p = parse_text(text, today=date(2026, 10, 1), **kw)
        got = {"name": p.name, "email": p.email, "phone": p.phone, "location": p.location,
               "degree": p.education[0].degree if p.education else None, "university": p.education[0].university if p.education else None}
        for k, v in got.items():
            ok = n(v) == n(gt[k])
            single[k] += ok
            if not ok:
                misses.append(f"{stem} {k}: got {v!r} want {gt[k]!r}")
        ok = abs(p.years_exp - gt["years_exp"]) <= .25
        single["years_exp"] += ok
        if not ok:
            misses.append(f"{stem} years {p.years_exp} want {gt['years_exp']}")
        for k, have in {"skills": p.skills, "titles": [e.title for e in p.experience], "companies": [e.company for e in p.experience]}.items():
            a, b = sorted(map(n, filter(None, have))), sorted(map(n, gt[k]))
            tmp = list(b)
            tp = 0
            for x in a:
                if x in tmp:
                    tmp.remove(x)
                    tp += 1
            m = multi[k]
            m[0] += tp
            m[1] += len(a) - tp
            m[2] += len(b) - tp
            if a != b:
                misses.append(f"{stem} {k}: got {a} want {b}")
    rows = {k: v / len(cases) for k, v in single.items()}
    out = {k: {"accuracy": round(v, 3)} for k, v in rows.items()}
    for k, (tp, fp, fn) in multi.items():
        pr, rc = tp / max(1, tp + fp), tp / max(1, tp + fn)
        rows[k] = 2 * pr * rc / max(1e-9, pr + rc)
        out[k] = {"precision": round(pr, 3), "recall": round(rc, 3), "f1": round(rows[k], 3)}
    out["mean_field_score"] = round(sum(rows.values()) / len(rows), 3)
    return out, misses


result = {}
for label, kw in {"gliner_only": dict(use_rules=False), "rules_only": dict(use_ner=False), "gliner+rules": {}}.items():
    result[label], misses = run(**kw)
    print(label, json.dumps(result[label]))
if "-v" in sys.argv:
    print("\n".join(misses))
(pathlib.Path(__file__).parent / f"parser_{split}.json").write_text(json.dumps(result, indent=1))
