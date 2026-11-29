"""Road access per grid pixel, from OpenStreetMap (Geofabrik GCC States extract, ODbL 1.0).

Run on GitHub Actions (needs the network):

    python -m analog.grid_roads

Writes, packed like the layer atlases (64 cells per PNG, same atlas positions, ~217 m pixels):

  web/public/grid/roads_NN.png   R = distance to the nearest paved road, in 100 m steps (255 = 25.5 km or more)
                                 G = distance to the nearest road of any kind incl. tracks, same units
  web/public/data/roads.json     source, extract date, road counts and lengths by class, encoding

"Paved" means OSM highway = motorway, trunk, primary, secondary, tertiary, unclassified, residential,
living_street, service (and their _link roads) whose surface tag is not an unpaved value.
"Any road" adds highway = track and roads tagged with an unpaved surface.
"""

from __future__ import annotations

import datetime as dt
import json
import math
import subprocess
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt

REPO_DIR = Path(__file__).resolve().parents[3]
GRID_JSON = REPO_DIR / "web" / "public" / "data" / "oman_grid.json"
ATLAS_DIR = REPO_DIR / "web" / "public" / "grid"
ROADS_JSON = REPO_DIR / "web" / "public" / "data" / "roads.json"
PBF_URL = "https://download.geofabrik.de/asia/gcc-states-latest.osm.pbf"
PBF = REPO_DIR / "gcc-states-latest.osm.pbf"

PAVED = {"motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential",
         "living_street", "service", "motorway_link", "trunk_link", "primary_link", "secondary_link",
         "tertiary_link"}
TRACK = {"track"}
UNPAVED_SURFACE = {"unpaved", "dirt", "gravel", "sand", "ground", "earth", "compacted", "fine_gravel",
                   "mud", "rock", "pebblestone", "grass"}

# Raster over Oman in a local equirectangular projection (metres).
LON0, LON1, LAT0, LAT1 = 51.8, 60.0, 16.4, 26.6
COS0 = math.cos(math.radians(21.5))
M = 111320.0
RES = 150.0
W = int((LON1 - LON0) * M * COS0 / RES) + 1
H = int((LAT1 - LAT0) * M / RES) + 1
ATLAS_SIDE = 8


def to_px(lon: np.ndarray, lat: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    return (lon - LON0) * M * COS0 / RES, (LAT1 - lat) * M / RES


def read_roads() -> tuple[list[np.ndarray], list[int], dict[str, float]]:
    import osmium

    lines: list[np.ndarray] = []
    kinds: list[int] = []  # 0 paved, 1 any (track or unpaved)
    km = {"paved": 0.0, "track_or_unpaved": 0.0}

    class H(osmium.SimpleHandler):
        def way(self, w):  # noqa: N802 - osmium API
            hw = w.tags.get("highway")
            if hw is None:
                return
            surface = w.tags.get("surface", "")
            if hw in PAVED and surface not in UNPAVED_SURFACE:
                kind = 0
            elif hw in TRACK or (hw in PAVED and surface in UNPAVED_SURFACE):
                kind = 1
            else:
                return
            try:
                pts = np.array([(n.lon, n.lat) for n in w.nodes], dtype=np.float64)
            except osmium.InvalidLocationError:
                return
            if len(pts) < 2:
                return
            if pts[:, 0].max() < LON0 or pts[:, 0].min() > LON1 or pts[:, 1].max() < LAT0 or pts[:, 1].min() > LAT1:
                return
            lines.append(pts)
            kinds.append(kind)
            dx = np.diff(pts[:, 0]) * M * np.cos(np.radians(pts[1:, 1]))
            dy = np.diff(pts[:, 1]) * M
            km["paved" if kind == 0 else "track_or_unpaved"] += float(np.hypot(dx, dy).sum()) / 1000

    H().apply_file(str(PBF), locations=True, idx="flex_mem")
    return lines, kinds, km


def rasterize(lines: list[np.ndarray], kinds: list[int], want: set[int]) -> np.ndarray:
    grid = np.zeros((H, W), dtype=bool)
    for pts, k in zip(lines, kinds):
        if k not in want:
            continue
        x, y = to_px(pts[:, 0], pts[:, 1])
        for i in range(len(x) - 1):
            n = int(max(abs(x[i + 1] - x[i]), abs(y[i + 1] - y[i])) * 2) + 2
            xs = np.linspace(x[i], x[i + 1], n).astype(np.int64)
            ys = np.linspace(y[i], y[i + 1], n).astype(np.int64)
            ok = (xs >= 0) & (xs < W) & (ys >= 0) & (ys < H)
            grid[ys[ok], xs[ok]] = True
    return grid


def distance_m(grid: np.ndarray) -> np.ndarray:
    d = distance_transform_edt(~grid).astype(np.float32)
    return d * RES


def main() -> None:
    if not PBF.exists():
        subprocess.run(["curl", "-sSfL", "-o", str(PBF), PBF_URL], check=True)
    lines, kinds, km = read_roads()
    print(f"roads: {len(lines)} ways, {km}")
    d_paved = distance_m(rasterize(lines, kinds, {0}))
    d_any = distance_m(rasterize(lines, kinds, {0, 1}))

    grid = json.loads(GRID_JSON.read_text(encoding="utf-8"))
    atlases: dict[str, Image.Image] = {}
    for c in grid["cells"]:
        hm = c["heightmap"]
        px = hm["px"]
        half = hm["size_km"] * 500.0
        step = hm["size_km"] * 1000.0 / px
        off = -half + step * (np.arange(px) + 0.5)
        xx, yy = np.meshgrid(off, off)  # x east, y south, metres from the cell centre
        lat = c["lat"] - yy / M
        lon = c["lon"] + xx / (M * math.cos(math.radians(c["lat"])))
        gx, gy = to_px(lon, lat)
        gx = np.clip(gx.astype(np.int64), 0, W - 1)
        gy = np.clip(gy.astype(np.int64), 0, H - 1)
        rgb = np.zeros((px, px, 3), dtype=np.uint8)
        rgb[..., 0] = np.clip(np.round(d_paved[gy, gx] / 100.0), 0, 255).astype(np.uint8)
        rgb[..., 1] = np.clip(np.round(d_any[gy, gx] / 100.0), 0, 255).astype(np.uint8)
        key = hm["atlas"].replace("atlas_", "roads_")
        if key not in atlases:
            atlases[key] = Image.new("RGB", (ATLAS_SIDE * px,) * 2, (255, 255, 0))
        atlases[key].paste(Image.fromarray(rgb, "RGB"), (hm["col"] * px, hm["row"] * px))
    for key, img in atlases.items():
        img.save(ATLAS_DIR / key, "PNG", optimize=True)

    ROADS_JSON.write_text(json.dumps({
        "source": "OpenStreetMap contributors, Geofabrik GCC States extract (ODbL 1.0)",
        "url": PBF_URL,
        "fetched": dt.date.today().isoformat(),
        "ways": {"paved": kinds.count(0), "track_or_unpaved": kinds.count(1)},
        "km": {k: round(v) for k, v in km.items()},
        "encoding": "roads_NN.png, same atlas positions as layers_NN.png: R = metres to nearest paved road / 100, "
                    "G = metres to nearest road of any kind incl. tracks / 100, 255 = 25.5 km or more",
        "raster_m": RES,
    }, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
