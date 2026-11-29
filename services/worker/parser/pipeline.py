import re
from datetime import date
from functools import lru_cache

from .models import CandidateProfile, Education, Experience
from .pdf import extract_text
from .rules import RANGE, date_range, find_email, find_phone, sections, total_years
from .skills import find_skills, normalise

LABELS = ["person", "location", "skill", "job title", "company", "degree", "university"]


@lru_cache
def _gliner():
    from gliner import GLiNER

    return GLiNER.from_pretrained("urchade/gliner_medium-v2.1")


@lru_cache
def _spacy():
    import spacy

    nlp = spacy.blank("en")
    nlp.add_pipe("sentencizer")
    return nlp


def _ents(text: str, labels: list[str], threshold: float) -> list[dict]:
    """GLiNER truncates long input, so feed it whole lines in ~900 character chunks."""
    out, chunk, n = [], [], 0
    lines = []
    for line in text.splitlines():
        # spaCy splits very long lines (dense paragraphs) into sentences
        lines += [s.text for s in _spacy()(line).sents] if len(line) > 400 else [line]
    for line in [*lines, None]:
        if line is None or n + len(line) > 900:
            if chunk:
                out += _gliner().predict_entities("\n".join(chunk), labels, threshold=threshold)
            chunk, n = [], 0
        if line:
            chunk.append(line)
            n += len(line)
    return out


def _best(ents, label):
    c = [e for e in ents if e["label"] == label]
    return max(c, key=lambda e: e["score"])["text"].strip(" ,|•-—()") if c else None


def _clean_name(s: str | None) -> str | None:
    if not s:
        return None
    s = re.sub(r"\s+", " ", s).strip(" ,|")
    return s.title() if s.isupper() or s.islower() else s


def parse_experience(text: str, use_ner=True, today: date | None = None) -> tuple[list[Experience], float]:
    lines = [ln for ln in text.splitlines() if ln.strip()]
    anchors = [i for i, ln in enumerate(lines) if date_range(ln, today)]
    bullet = re.compile(r"^\s*[-•*▪◦–]\s+")
    starts = []
    for i in anchors:
        # Date on its own line: the title/company line sits just above it.
        alone = len(RANGE.sub("", lines[i]).strip(" ()|,-–—")) < 3
        starts.append(i - 1 if alone and i > 0 and not bullet.match(lines[i - 1]) and (i - 1) not in anchors else i)
    items, ranges = [], []
    for n, (a, s) in enumerate(zip(anchors, starts, strict=True)):
        stop = starts[n + 1] if n + 1 < len(starts) else len(lines)
        rng = date_range(lines[a], today)
        ranges.append(rng)
        head = " ".join(lines[s:a + 1])
        title = company = None
        if use_ner:
            found = _ents(RANGE.sub("", head).replace("()", "").strip(), ["job title", "company"], 0.3)
            title, company = _best(found, "job title"), _best(found, "company")
        head_bits = [b.strip(" ()") for b in re.split(r"\s[—–|-]\s|,\s|\sat\s", RANGE.sub("", head).replace("()", "")) if b.strip(" ()")]
        if len(head_bits) == 2:  # the half NER missed
            if title and not company:
                company = next((b for b in head_bits if b.lower() != title.lower()), None)
            elif company and not title:
                title = next((b for b in head_bits if b.lower() != company.lower()), None)
        fmt = "{0[0]:04d}-{0[1]:02d}".format
        items.append(Experience(title=title, company=company, start=fmt(rng[0]), end=None if rng[2] else fmt(rng[1]),
                                summary=" ".join(bullet.sub("", x).strip() for x in lines[a + 1:stop])[:1200]))
    return items, total_years(ranges)


def parse_text(text: str, *, use_rules=True, use_ner=True, today: date | None = None) -> CandidateProfile:
    """use_rules / use_ner exist so the evaluation can ablate each half."""
    sec = sections(text)
    header = sec.get("header", "") or text[:400]
    p = CandidateProfile()
    ents = _ents(header, ["person", "location", "email", "phone number"], 0.35) if use_ner else []
    p.name = _clean_name(_best(ents, "person"))
    p.location = _best(ents, "location")
    if use_rules:
        p.email, p.phone = find_email(text), find_phone(header) or find_phone(text)
        first = next((ln.strip() for ln in header.splitlines() if ln.strip()), "")
        if not p.name and re.fullmatch(r"[^\d@|,]{3,50}", first) and 2 <= len(first.split()) <= 4:
            p.name = _clean_name(first)
        for ln in header.splitlines():
            for bit in re.split(r"\s[|•·]\s|\s{2,}", ln):
                bit = bit.strip()
                # "City, Region": completes a city NER found, or supplies one it missed
                if re.fullmatch(r"[A-Z][\w .'-]+, [A-Z][\w .'-]+", bit) and (not p.location or p.location in bit):
                    p.location = bit
    else:
        p.email, p.phone = _best(ents, "email"), _best(ents, "phone number")

    skills: set[str] = set()
    if use_rules:
        skills |= find_skills(sec.get("skills", ""), trusted=True) | find_skills(text, trusted=False)
        p.skills = sorted(skills, key=str.lower)
    if use_ner:
        # Unknown skills are only accepted from the skills section, where precision is high.
        for e in _ents(sec.get("skills", ""), ["skill", "tool", "technology"], 0.5):
            raw = e["text"].strip(" ,.;•")
            name = normalise(raw) if use_rules else raw
            if use_rules and name is None:
                # A multi-skill span ("Python, Go") was already handled by the dictionary.
                if find_skills(raw, trusted=True) or not 2 <= len(raw) <= 40 or len(raw.split()) > 4:
                    continue
                name = raw
            skills.add(name)
        p.skills = sorted(skills, key=str.lower)

    p.experience, p.years_exp = parse_experience(sec.get("experience", ""), use_ner, today)
    edu = sec.get("education", "")
    if edu and use_ner:
        for line in [ln for ln in edu.splitlines() if ln.strip()][:6]:
            e = _ents(line, ["degree", "university"], 0.3)
            deg, uni = _best(e, "degree"), _best(e, "university")
            years = re.findall(r"\b(?:19|20)\d\d\b", line)
            if deg or uni:
                p.education.append(Education(degree=deg, university=uni, year=int(years[-1]) if years else None))
    checks = [p.name, p.email, p.skills, p.experience, p.experience and all(x.title for x in p.experience), p.years_exp > 0]
    p.confidence = round(sum(bool(c) for c in checks) / len(checks), 2)
    return p


def parse_pdf(data: bytes, today: date | None = None) -> tuple[CandidateProfile, str]:
    text, _ = extract_text(data)
    return parse_text(text, today=today), text
