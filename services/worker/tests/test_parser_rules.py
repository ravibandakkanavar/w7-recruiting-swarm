from datetime import date

import pytest

from parser.pdf import UnreadablePdf, extract_text
from parser.rules import date_range, find_email, find_phone, sections, total_years
from parser.skills import find_skills, normalise

T = date(2026, 11, 1)


def test_contact():
    assert find_email("x Jane.Doe+cv@Example.co.uk, y") == "jane.doe+cv@example.co.uk"
    assert find_phone("call +1 (512) 555-0100 now") == "+1 (512) 555-0100"
    assert find_phone("2019 - 2021") is None


@pytest.mark.parametrize("s,want", [
    ("Jan 2020 - Mar 2021", ((2020, 1), (2021, 3), False)),
    ("January 2020 – Present", ((2020, 1), (2026, 11), True)),
    ("03/2018 - 04/2019", ((2018, 3), (2019, 4), False)),
    ("2018 - 2019", ((2018, 1), (2019, 12), False)),
    ("2018 to Dec 2019", ((2018, 1), (2019, 12), False)),
    ("Mar 2021 - Jan 2020", None), ("no dates", None)])
def test_ranges(s, want):
    assert date_range(s, T) == want


def test_overlap_counts_once():
    assert total_years([((2020, 1), (2020, 12), False), ((2020, 7), (2021, 12), False)]) == 2.0
    assert total_years([((2020, 1), (2021, 12), False), ((2020, 3), (2020, 5), False)]) == 2.0
    assert total_years([]) == 0


def test_skills():
    assert normalise("JS") == "JavaScript" and normalise(" k8s.") == "Kubernetes" and normalise("zzz") is None
    assert find_skills("Java, JavaScript, C++, C#, Next.js", trusted=True) == {"Java", "JavaScript", "C++", "C#", "Next.js"}
    assert find_skills("I go and express the rest", trusted=False) == set()
    assert find_skills("Node.js", trusted=True) == {"Node.js"}


def test_sections():
    s = sections("Jane\nWORK EXPERIENCE:\nfoo\nTools & Technologies\nGo")
    assert s["header"] == "Jane" and s["experience"] == "foo" and s["skills"] == "Go"


def test_garbage_pdf_is_permanent_error():
    with pytest.raises(UnreadablePdf):
        extract_text(b"%PDF-1.4 nope")


def test_unmapped_bullets_are_normalised():
    import pathlib

    f = pathlib.Path(__file__).resolve().parents[3] / "fixtures/resumes/dev/02_data.pdf"
    assert "(cid:" not in extract_text(f.read_bytes())[0]
