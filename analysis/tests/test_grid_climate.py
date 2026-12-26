import json

import pytest

from analog import grid_climate


@pytest.mark.skipif(not grid_climate.POWER_FILE.exists(), reason="POWER data not fetched")
def test_cell_climate_matches_power_and_is_committed():
    out = grid_climate.build()
    power = json.loads(grid_climate.POWER_FILE.read_text(encoding="utf-8"))
    cid, m = next(iter(out["cells"].items()))
    p = power[cid]["properties"]["parameter"]
    assert m["t_range"][0] == round(p["T2M_RANGE"]["JAN"], 1)
    assert m["rain_mm"][6] == round(p["PRECTOTCORR"]["JUL"] * 31, 1)
    assert all(len(v) == 12 for v in m.values())
    committed = json.loads(grid_climate.OUT.read_text(encoding="utf-8"))
    assert committed == json.loads(json.dumps(out))
