"""The VEX Scout rules file (web/src/data/rules.json), read by Python.

The same file is read by the website (web/src/lib/rules.ts), so the thresholds used here and on the page
cannot drift apart. Each rule carries its values, unit, meaning (EN + AR) and basis ("sourced" with a
checked source, or "team_assumption").
"""

from __future__ import annotations

import json
from functools import lru_cache
from typing import Any

from . import REPO_DIR

RULES_FILE = REPO_DIR / "web" / "src" / "data" / "rules.json"


@lru_cache(maxsize=1)
def load() -> dict[str, dict[str, Any]]:
    data = json.loads(RULES_FILE.read_text(encoding="utf-8"))
    return {r["id"]: r for r in data["rules"]}


def rv(rule_id: str, key: str) -> float:
    """One value of a rule; a missing rule or key is an error, never a silent default."""
    return float(load()[rule_id]["values"][key])
