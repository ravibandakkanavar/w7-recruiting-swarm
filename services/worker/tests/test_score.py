from scoring.score import candidate_text, fit


def test_blend_matches_plan_weights():
    s, b = fit(0.8, ["JavaScript", "React"], ["JS", "React", "Go"], 2, 4)
    assert abs(s - (0.6 * .8 + 0.3 * 2 / 3 + 0.1 * .5)) < 1e-3
    assert b["matched"] == ["JS", "React"] and b["missing"] == ["Go"]


def test_unspecified_parts_renormalise():
    assert fit(0.5, [], [], 0, 0)[0] == 0.5


def test_bounds():
    assert fit(-.2, [], ["Go"], 0, 5)[0] == 0
    assert fit(1.2, ["Go"], ["Go"], 50, 5)[0] == 1


def test_embedding_text_excludes_protected_fields():
    t = candidate_text(["Go"], [{"title": "Engineer", "company": "Acme", "summary": "Built APIs"}], 3)
    assert "Engineer" in t and "Built APIs" in t and "3 years" in t
