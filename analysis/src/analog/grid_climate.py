"""Monthly climate per VEX Scout cell for the readiness calendar (python -m analog.grid_climate).

Reads the NASA POWER climatology already fetched for every cell centre (data/processed/grid/nasa_power_cells.json,
2001-2025) and writes web/public/data/cell_climate.json with the monthly values the grid does not carry:
daily temperature range (T2M_RANGE, deg C), rain (PRECTOTCORR, mm per month) and relative humidity (RH2M, %).
Monthly mean temperature and wind are already in oman_grid.json (env.t2m_monthly, env.wind_monthly).
No value is estimated or filled: a cell with a fill value is left out.
"""

from __future__ import annotations

import json
from typing import Any

from . import REPO_DIR
from .scout_ai import MONTHS, POWER_FILE

OUT = REPO_DIR / "web" / "public" / "data" / "cell_climate.json"
DAYS = [31, 28.25, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]


def cell_months(raw: dict[str, Any]) -> dict[str, list[float]] | None:
    p = raw["properties"]["parameter"]
    fill = raw["header"].get("fill_value", -999.0)
    if any(p[n][m] == fill for n in ("T2M_RANGE", "PRECTOTCORR", "RH2M") for m in MONTHS):
        return None
    return {
        "t_range": [round(p["T2M_RANGE"][m], 1) for m in MONTHS],
        "rain_mm": [round(p["PRECTOTCORR"][m] * d, 1) for m, d in zip(MONTHS, DAYS)],
        "rh": [round(p["RH2M"][m]) for m in MONTHS],
    }


def build() -> dict[str, Any]:
    power = json.loads(POWER_FILE.read_text(encoding="utf-8"))
    header = next(iter(power.values()))["header"]
    cells = {cid: m for cid, raw in sorted(power.items()) if (m := cell_months(raw))}
    return {
        "source": "NASA POWER Climatology API (" + header["api"]["version"] + "), " + header["range"],
        "note": "Monthly means at each cell centre; POWER's native grid (0.5 x 0.625 deg) is coarser than the cells. "
                "Rain = PRECTOTCORR (mm/day) x days in the month (February 28.25).",
        "months": MONTHS,
        "cells": cells,
    }


def main() -> None:
    out = build()
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(out['cells'])} cells -> {OUT}")


if __name__ == "__main__":
    main()
