"""Skill dictionary: canonical name -> aliases. Matching is case-insensitive on token boundaries."""
import re

SKILLS: dict[str, list[str]] = {
    "JavaScript": ["js", "ecmascript"], "TypeScript": ["ts"], "Python": ["python3"], "Java": [], "Go": ["golang"], "Rust": [],
    "C++": ["cpp"], "C#": ["csharp", "c sharp"], "Ruby": [], "PHP": [], "Kotlin": [], "Swift": [], "Scala": [], "R": [],
    "React": ["react.js", "reactjs"], "Next.js": ["nextjs", "next js"], "Vue.js": ["vue", "vuejs"], "Angular": ["angularjs"],
    "Svelte": [], "Node.js": ["node", "nodejs", "node js"], "Express": ["express.js", "expressjs"], "FastAPI": [], "Django": [],
    "Flask": [], "Spring Boot": ["springboot"], "Ruby on Rails": ["rails"], "GraphQL": [], "REST": ["rest api", "rest apis", "restful"],
    "gRPC": [], "HTML": ["html5"], "CSS": ["css3"], "Tailwind CSS": ["tailwind", "tailwindcss"], "Figma": [],
    "PostgreSQL": ["postgres", "psql"], "MySQL": [], "MongoDB": ["mongo"], "Redis": [], "SQL": [], "Elasticsearch": ["elastic search"],
    "Kafka": ["apache kafka"], "RabbitMQ": [], "Snowflake": [], "BigQuery": ["google bigquery"], "dbt": [], "Airflow": ["apache airflow"],
    "Apache Spark": ["spark", "pyspark"], "Hadoop": [], "Pandas": [], "NumPy": [], "scikit-learn": ["sklearn", "scikit learn"],
    "PyTorch": ["torch"], "TensorFlow": ["tf"], "NLP": ["natural language processing"], "Machine Learning": ["ml"],
    "Computer Vision": [], "LLM": ["llms", "large language models"], "pgvector": [], "spaCy": [],
    "AWS": ["amazon web services"], "Azure": ["microsoft azure"], "GCP": ["google cloud", "google cloud platform"],
    "Docker": [], "Kubernetes": ["k8s"], "Terraform": [], "Ansible": [], "Jenkins": [], "GitHub Actions": [], "CI/CD": ["ci cd"],
    "Git": [], "Linux": [], "Playwright": [], "Cypress": [], "Jest": [], "Selenium": [], "Microservices": ["micro-services"],
    "Salesforce": [], "HubSpot": [], "CRM": [], "Negotiation": [], "Forecasting": [], "Excel": ["microsoft excel"],
    "Presentation": ["presentations"], "Account Management": [], "Tableau": [], "Power BI": ["powerbi"], "Jira": [], "Agile": ["scrum"],
}
# Aliases/names that are also ordinary words: only trusted inside a skills section.
AMBIGUOUS = {"go", "r", "node", "express", "rest", "rails", "spark", "swift", "excel", "presentation", "presentations", "js", "ts",
             "tf", "ml", "torch", "vue", "react", "forecasting", "negotiation", "elastic search", "git", "agile", "ruby", "rust"}
_LOOKUP = {a.lower(): c for c, al in SKILLS.items() for a in [c, *al]}
_RX = re.compile(r"(?<![\w+#.])(" + "|".join(re.escape(a) for a in sorted(_LOOKUP, key=len, reverse=True)) + r")(?![\w+#]|\.\w)", re.I)


def normalise(skill: str) -> str | None:
    """Canonical dictionary name, or None when the dictionary does not know it."""
    return _LOOKUP.get(re.sub(r"\s+", " ", skill).strip(" .,;:•-").lower())


def find_skills(text: str, *, trusted: bool) -> set[str]:
    out = set()
    for m in _RX.finditer(text):
        raw = m.group(1)
        # Outside a skills section an ambiguous word must at least be capitalised like a proper noun.
        if not trusted and raw.lower() in AMBIGUOUS and (raw.islower() or len(raw) <= 2):
            continue
        out.add(_LOOKUP[raw.lower()])
    return out
