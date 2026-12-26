"""Fingerprints of the data the site serves (python -m analog.manifest [--check]).

Writes web/public/data-manifest.json: for every web/public/data/*.json and every grid atlas
(web/public/grid/*), its path, size in bytes, SHA-256, the source and the script that made it, and its date
when the file records one (else "not recorded"). `--check` exits 1 if any file changed without the manifest
being rebuilt; tests/test_manifest.py does the same check.

A matching hash proves the file is the one listed, unchanged. It does not prove that the data are correct.
"""

from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path
from typing import Any

from . import REPO_DIR

PUBLIC = REPO_DIR / "web" / "public"
OUT = PUBLIC / "data-manifest.json"
NOTE = ("A matching SHA-256 proves a file is byte-for-byte the one listed here. It does not prove the data are correct: "
        "for that, see the sources and methods.")

# file name prefix -> (source, script that writes it). Source text is short; full credits are on the Sources page.
ORIGIN: list[tuple[str, str, str]] = [
    ("data/ai_eval.json", "derived from oman_grid.json and NASA POWER (honest leave-one-out test)", "python -m analog.ai_eval"),
    ("data/buildings.json", "Overture Maps buildings (ODbL 1.0): OpenStreetMap, Microsoft, Google, Esri", "python -m analog.grid_buildings; python -m analog.grid_heights"),
    ("data/cell_climate.json", "NASA POWER Climatology API, 2001-2025", "python -m analog.grid_climate"),
    ("data/cell_layers.json", "ESA WorldCover 2021, JRC Global Surface Water v1.4, NASADEM, NASA MODIS MOD11A2 (listed inside the file)", "python -m analog.grid_layers"),
    ("data/environment.json", "NASA POWER Climatology API", "python -m analog.environment"),
    ("data/land_model.json", "land-check model fitted on the grid layers", "python -m analog.land_model"),
    ("data/oman_grid.json", "NASADEM_HGT v001, ESA WorldCover 2021, NASA POWER, Natural Earth (listed inside the file)", "python -m analog.grid; python -m analog.scout_ai"),
    ("data/oman_places.json", "Natural Earth (public domain), GeoNames (CC BY 4.0)", "python -m analog.places"),
    ("data/roads.json", "OpenStreetMap contributors (ODbL 1.0), Geofabrik GCC extract", "python -m analog.grid_roads"),
    ("data/sites.json", "NASA and partner datasets per site (see the Sources page)", "python -m analog.compute; python -m analog.export"),
    ("data/vex-saved-answers.json", "answers of the live assistant, reviewed by hand", "not recorded"),
    ("grid/atlas_", "NASADEM_HGT v001 (terrain heightmaps)", "python -m analog.grid"),
    ("grid/land_", "land-check model score and drainage per pixel, from the grid layers", "python -m analog.land_model"),
    ("grid/hd_", "NASADEM_HGT v001 (high-detail terrain)", "python -m analog.grid_layers"),
    ("grid/layers_", "ESA WorldCover 2021, JRC Global Surface Water v1.4, NASA MODIS MOD11A2", "python -m analog.grid_layers"),
    ("grid/roads_", "OpenStreetMap contributors (ODbL 1.0)", "python -m analog.grid_roads"),
    ("grid/bld_", "Overture Maps buildings (ODbL 1.0)", "python -m analog.grid_buildings"),
]


def origin(rel: str) -> tuple[str, str]:
    for prefix, src, script in ORIGIN:
        if rel.startswith(prefix):
            return src, script
    return "not recorded", "not recorded"


def recorded_date(path: Path) -> str:
    """The date a JSON file records about itself (generated / fetched / made), else "not recorded"."""
    if path.suffix != ".json":
        return "not recorded"
    try:
        d = json.loads(path.read_text(encoding="utf-8"))
    except (ValueError, UnicodeDecodeError):
        return "not recorded"
    if isinstance(d, dict):
        for k in ("generated", "fetched", "made"):
            if isinstance(d.get(k), str) and d[k]:
                return d[k]
    return "not recorded"


def files() -> list[Path]:
    out = sorted((PUBLIC / "data").glob("*.json")) + sorted(p for p in (PUBLIC / "grid").iterdir() if p.is_file())
    return [p for p in out if p.name != OUT.name]


def build() -> dict[str, Any]:
    entries = []
    for p in files():
        rel = p.relative_to(PUBLIC).as_posix()
        src, script = origin(rel)
        entries.append({
            "path": rel,
            "bytes": p.stat().st_size,
            "sha256": hashlib.sha256(p.read_bytes()).hexdigest(),
            "source": src,
            "made_by": script,
            "date": recorded_date(p),
        })
    return {"algorithm": "SHA-256", "note": NOTE, "files": entries}


def drift(committed: dict[str, Any], fresh: dict[str, Any]) -> list[str]:
    """Paths that differ between the committed manifest and the files on disk (added, removed or changed)."""
    a = {e["path"]: e for e in committed.get("files", [])}
    b = {e["path"]: e for e in fresh["files"]}
    return sorted(p for p in a.keys() | b.keys() if a.get(p) != b.get(p))


def main() -> None:
    fresh = build()
    if "--check" in sys.argv:
        committed = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}
        bad = drift(committed, fresh)
        if bad:
            print("data-manifest.json is out of date for:\n  " + "\n  ".join(bad) + "\nRun: python -m analog.manifest")
            sys.exit(1)
        print(f"OK: {len(fresh['files'])} files match data-manifest.json")
        return
    OUT.write_text(json.dumps(fresh, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(fresh['files'])} files -> {OUT}")


if __name__ == "__main__":
    main()
