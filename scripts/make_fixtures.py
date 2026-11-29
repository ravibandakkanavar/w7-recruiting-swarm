"""Generate 24 SYNTHETIC resumes (PDF) + ground truth. All people are invented.
dev/ = used while building the parser. holdout/ = different layouts and headings, only used to report accuracy."""
import json
import pathlib
import random

from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import simpleSplit
from reportlab.pdfgen import canvas

OUT = pathlib.Path(__file__).resolve().parent.parent / "fixtures/resumes"
R = random.Random(7)
NAMES = ["Amara Okafor", "Liam Petersen", "Priya Raman", "Mateo Alvarez", "Hannah Weiss", "Kenji Nakamura", "Zoe Marchetti",
         "Tariq Haddad", "Ingrid Solberg", "Devon Clarke", "Meera Kulkarni", "Oscar Lindqvist", "Fatima Zahra", "Noah Abernathy",
         "Yuki Tanabe", "Elena Popescu", "Samuel Osei", "Clara Beaumont", "Rohan Deshpande", "Nadia Kowalska", "Victor Almeida",
         "Aisling Byrne", "Tomas Novak", "Leila Farahani"]
CITIES = ["Bengaluru, India", "Berlin, Germany", "Austin, TX", "Toronto, Canada", "Lisbon, Portugal", "Dublin, Ireland"]
UNIS = ["Northfield University", "Harlow Institute of Technology", "University of Westmarch", "Calder State University", "Eastvale College"]
COMPANIES = ["Brightloom", "Northwind Labs", "Quantico Retail", "Harbor Health", "Fernway Systems", "Oakline Bank", "Pixelforge", "Tidewater Logistics"]
TRACKS = {
    "backend": (["Backend Engineer", "Senior Software Engineer", "Platform Engineer"], ["Python", "Go", "PostgreSQL", "Docker", "Kubernetes", "AWS", "Redis", "FastAPI", "Kafka", "Terraform"],
                ["Built payment APIs in {a} serving 4M requests a day", "Migrated a monolith to services running on {b}", "Cut p99 latency by 40% using {c}"]),
    "frontend": (["Frontend Engineer", "Senior Frontend Developer", "UI Engineer"], ["JavaScript", "TypeScript", "React", "Next.js", "Tailwind CSS", "GraphQL", "Node.js", "Playwright", "CSS", "Figma"],
                 ["Led a design system in {a} used by nine teams", "Rebuilt checkout with {b}, raising conversion 6%", "Introduced automated tests with {c}"]),
    "data": (["Data Scientist", "Machine Learning Engineer", "Data Engineer"], ["Python", "SQL", "PyTorch", "scikit-learn", "Apache Spark", "Airflow", "Pandas", "dbt", "Snowflake", "NLP"],
             ["Shipped a churn model in {a}", "Owned pipelines on {b} for 2TB of daily data", "Improved forecast accuracy 18% with {c}"]),
    "sales": (["Account Executive", "Sales Manager", "Customer Success Manager"], ["Salesforce", "Negotiation", "HubSpot", "Forecasting", "Excel", "Presentation", "CRM", "Account Management"],
              ["Closed $2.1M in new business using {a}", "Ran quarterly reviews with {b}", "Coached six representatives on {c}"]),
}
ALIASES = {"JavaScript": "JS", "PostgreSQL": "Postgres", "Kubernetes": "K8s", "TypeScript": "TS", "Node.js": "NodeJS", "scikit-learn": "sklearn", "Apache Spark": "PySpark"}
MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
HEAD = {"dev": [("SUMMARY", "EXPERIENCE", "EDUCATION", "SKILLS"), ("Profile", "Work Experience", "Education", "Technical Skills")],
        "holdout": [("About", "Employment History", "Academic Background", "Core Competencies"), ("Overview", "Professional Experience", "Qualifications", "Tools & Technologies")]}


def make(i):
    split = "dev" if i < 12 else "holdout"
    layout = i % 2
    track = list(TRACKS)[i % 4]
    titles, pool, bullets = TRACKS[track]
    name = NAMES[i]
    skills = R.sample(pool, R.randint(5, 7))
    shown = [ALIASES.get(s, s) if R.random() < .4 else s for s in skills]
    email = f"{name.split()[0].lower()}.{name.split()[1].lower()}{i}@example.com"
    phone = R.choice([f"+1 (512) 555-01{i:02d}", f"+49 30 5550 {1000+i}", f"+91 98450 55{100+i}"])
    end = (2026, 10)
    jobs, total, cursor = [], 0, end
    for n in range(R.randint(1, 3)):
        m = R.randint(14, 44)
        e = cursor
        s_abs = e[0] * 12 + e[1] - 1 - m + 1
        s = (s_abs // 12, s_abs % 12 + 1)
        jobs.append({"title": R.choice(titles), "company": R.choice(COMPANIES), "start": s, "end": e, "current": n == 0})
        total += m
        p = s_abs - 1 - R.choice([0, 0, 3])
        cursor = (p // 12, p % 12 + 1)
    uni, deg = R.choice(UNIS), R.choice(["BSc Computer Science", "MSc Data Analytics", "Bachelor of Engineering", "BA Economics"])
    city = R.choice(CITIES)
    h = HEAD[split][(i // 2) % 2]

    def d(p):
        if split == "holdout" and layout:
            return f"{p[1]:02d}/{p[0]}"
        return f"{MON[p[1]-1]} {p[0]}"
    lines = [("n", name.upper() if layout and split == "holdout" else name)]
    if split == "holdout" and not layout:
        lines += [("b", jobs[0]["title"])]
    sep = " | " if layout else "  •  "
    lines += [("t", sep.join([email, phone, city]))]
    lines += [("h", h[0]), ("t", f"{jobs[0]['title']} who enjoys clear communication and practical problem solving.")]
    sk = [("h", h[3]), ("t", (", " if layout else " • ").join(shown))]
    if layout:
        lines += sk
    lines.append(("h", h[1]))
    for j in jobs:
        rng = f"{d(j['start'])} - {'Present' if j['current'] else d(j['end'])}"
        if layout:
            lines += [("b", f"{j['title']}, {j['company']}"), ("t", rng)]
        else:
            lines += [("b", f"{j['company']} — {j['title']} ({rng})")]
        a, b, c = R.sample(skills, 3)
        for t in R.sample(bullets, 2):
            lines.append(("t", "- " + t.format(a=a, b=b, c=c)))
    lines += [("h", h[2]), ("t", f"{deg}, {uni}, {jobs[-1]['start'][0]}")]
    if not layout:
        lines += sk
    p = OUT / split
    p.mkdir(parents=True, exist_ok=True)
    f = p / f"{i:02d}_{track}.pdf"
    c = canvas.Canvas(str(f), pagesize=A4, invariant=1)
    c.setTitle("Synthetic resume")
    y = 800
    for k, t in lines:
        font, size = {"n": ("Helvetica-Bold", 18), "h": ("Helvetica-Bold", 12), "b": ("Helvetica-Bold", 10), "t": ("Helvetica", 10)}[k]
        if k == "h":
            y -= 8
        for w in simpleSplit(t, font, size, 480):
            c.setFont(font, size)
            c.drawString(55, y, w)
            y -= size + 5
    c.save()
    (p / f"{i:02d}_{track}.json").write_text(json.dumps({
        "name": name, "email": email, "phone": phone, "location": city, "skills": sorted(skills),
        "years_exp": round(total / 12, 1), "as_of": "2026-10", "titles": [j["title"] for j in jobs], "companies": [j["company"] for j in jobs],
        "degree": deg, "university": uni}, indent=1))


for i in range(24):
    make(i)
print("wrote 24")
