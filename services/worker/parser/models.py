from pydantic import BaseModel, Field


class Experience(BaseModel):
    title: str | None = None
    company: str | None = None
    start: str | None = None  # YYYY-MM
    end: str | None = None  # YYYY-MM, None = present
    summary: str = ""


class Education(BaseModel):
    degree: str | None = None
    university: str | None = None
    year: int | None = None


class CandidateProfile(BaseModel):
    name: str | None = None
    email: str | None = None
    phone: str | None = None
    location: str | None = None
    skills: list[str] = Field(default_factory=list)
    years_exp: float = 0
    education: list[Education] = Field(default_factory=list)
    experience: list[Experience] = Field(default_factory=list)
    confidence: float = 0
