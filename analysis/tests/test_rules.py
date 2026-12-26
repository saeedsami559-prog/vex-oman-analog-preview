import json

from analog import rules, scout_ai


def test_rules_file_structure():
    data = json.loads(rules.RULES_FILE.read_text(encoding="utf-8"))
    ids = [r["id"] for r in data["rules"]]
    assert len(ids) == len(set(ids))
    for r in data["rules"]:
        assert r["id"].startswith("R-")
        assert r["values"] and all(isinstance(v, (int, float)) for v in r["values"].values())
        assert r["unit"] and r["meaning"]["en"] and r["meaning"]["ar"]
        assert r["basis"] in ("sourced", "team_assumption")
        if r["basis"] == "sourced":
            assert r["source"]["title"] and r["source"]["url"].startswith("https://")
        else:
            assert "source" not in r


def test_python_uses_the_rules_file():
    assert scout_ai.SAFE_DEG == rules.rv("R-SLOPE", "safe") == 10.0


def test_missing_rule_is_an_error():
    import pytest

    with pytest.raises(KeyError):
        rules.rv("R-SLOPE", "nope")
