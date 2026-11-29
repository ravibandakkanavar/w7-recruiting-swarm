"""Explainable fit score. Pure functions; no I/O."""
from parser.skills import normalise

WEIGHTS = {"similarity": 0.6, "skills": 0.3, "experience": 0.1}


def candidate_text(skills, experience, years) -> str:
    """Text to embed. Deliberately excludes name, contact details, location, age/gender cues and university."""
    roles = "; ".join(filter(None, (f"{e.get('title') or ''}: {e.get('summary') or ''}".strip(": ") for e in experience)))
    return f"Skills: {', '.join(skills)}. Roles: {roles}. Experience: {float(years):g} years."[:4000]


def job_text(title, description, must_have) -> str:
    return f"{title}. Required skills: {', '.join(must_have)}. {description}"[:4000]


def _key(s: str) -> str:
    return (normalise(s) or s).strip().lower()


def fit(similarity: float, candidate_skills, must_have, years, min_years) -> tuple[float, dict]:
    """Blend of the available parts. A part the JD does not specify is dropped and the weights renormalised."""
    have = {_key(s) for s in candidate_skills}
    matched = [s for s in must_have if _key(s) in have]
    missing = [s for s in must_have if _key(s) not in have]
    sim = min(1.0, max(0.0, float(similarity)))
    parts: dict[str, float] = {"similarity": sim}
    if must_have:
        parts["skills"] = len(matched) / len(must_have)
    if min_years and float(min_years) > 0:
        parts["experience"] = min(1.0, float(years) / float(min_years))
    total = sum(WEIGHTS[k] for k in parts)
    score = round(sum(WEIGHTS[k] * v for k, v in parts.items()) / total, 4)
    return score, {"parts": {k: round(v, 4) for k, v in parts.items()},
                   "weights": {k: round(WEIGHTS[k] / total, 4) for k in parts},
                   "matched": matched, "missing": missing, "years_exp": float(years), "min_years_exp": float(min_years or 0)}
