"""Deterministic extraction: sections, contact details, date ranges."""
import re
from datetime import date

EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
PHONE = re.compile(r"(?<![\w/])\+?\(?\d[\d\s().-]{7,17}\d(?!\w)")
HEADINGS = {
    "summary": ["summary", "profile", "about", "about me", "overview", "objective", "professional summary"],
    "experience": ["experience", "work experience", "professional experience", "employment", "employment history", "work history", "career history"],
    "education": ["education", "academic background", "qualifications", "education and training", "academic qualifications"],
    "skills": ["skills", "technical skills", "core competencies", "tools & technologies", "key skills", "technologies", "skills & tools",
               "tools and technologies", "competencies", "tech stack"],
    "other": ["projects", "certifications", "publications", "languages", "interests", "awards", "references", "volunteering"],
}
_HEAD = {h: k for k, hs in HEADINGS.items() for h in hs}
_MON = {m: i + 1 for i, m in enumerate("jan feb mar apr may jun jul aug sep oct nov dec".split())}
_POINT = r"(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+\d{4}|\d{1,2}/\d{4}|\d{4}-\d{2}|\d{4})"
RANGE = re.compile(rf"(?<![\d/])({_POINT})\s*(?:-|–|—|\bto\b)\s*({_POINT}|present|current|now|today|ongoing)(?![\d/])", re.I)


def sections(text: str) -> dict[str, str]:
    out: dict[str, list[str]] = {"header": []}
    cur = "header"
    for line in text.splitlines():
        key = _HEAD.get(line.strip().rstrip(":").lower())
        if key:
            cur = key
            out.setdefault(cur, [])
        else:
            out[cur].append(line)
    return {k: "\n".join(v).strip() for k, v in out.items()}


def find_email(text: str) -> str | None:
    m = EMAIL.search(text)
    return m.group(0).lower().rstrip(".") if m else None


def find_phone(text: str) -> str | None:
    for m in PHONE.finditer(text):
        digits = re.sub(r"\D", "", m.group(0))
        # year ranges such as "2019 - 2021" look phone-like
        if 9 <= len(digits) <= 15 and not re.fullmatch(r"\s*(?:19|20)\d\d\D+(?:19|20)\d\d\s*", m.group(0)):
            return m.group(0).strip()
    return None


def _point(s: str, *, is_end: bool) -> tuple[int, int] | None:
    s = s.lower().strip()
    if m := re.match(r"([a-z]{3})[a-z]*\.?,?\s+(\d{4})", s):
        mo, y = _MON.get(m.group(1)), int(m.group(2))
    elif m := re.match(r"(\d{1,2})/(\d{4})", s):
        mo, y = int(m.group(1)), int(m.group(2))
    elif m := re.match(r"(\d{4})-(\d{2})", s):
        y, mo = int(m.group(1)), int(m.group(2))
    elif m := re.match(r"(\d{4})", s):
        y, mo = int(m.group(1)), 12 if is_end else 1
    else:
        return None
    return (y, mo) if mo and 1 <= mo <= 12 and 1950 <= y <= 2100 else None


def date_range(line: str, today: date | None = None):
    """(start, end, is_current) as (year, month) tuples, or None."""
    m = RANGE.search(line)
    if not m:
        return None
    t = today or date.today()
    start = _point(m.group(1), is_end=False)
    current = not m.group(2)[0].isdigit() and _point(m.group(2), is_end=True) is None
    end = (t.year, t.month) if current else _point(m.group(2), is_end=True)
    if not start or not end or start > end:
        return None
    return start, end, current


def total_years(ranges) -> float:
    """Months covered by the union of inclusive month ranges, so overlapping jobs count once."""
    iv = sorted((s[0] * 12 + s[1], e[0] * 12 + e[1]) for s, e, _ in ranges)
    total, hi = 0, None
    for s, e in iv:
        s = s if hi is None else max(s, hi + 1)
        if e >= s:
            total += e - s + 1
            hi = e
    return round(total / 12, 1)
