"""Building heights for the VEX Scout drone from JRC GHS-BUILT-H (network step, runs on GitHub Actions):

    python -m analog.grid_heights   # rewrites web/public/grid/bld_NN.bin heights + data/buildings.json

Only 974 of the ~615,000 Overture footprints in Oman carry a mapped height, so the drone used to draw almost
every building at a default 4.5 m. This step fills the missing heights from satellite data:

Source: GHS-BUILT-H R2023A, average NET building height (ANBH), epoch 2018, 3 arc-second (~100 m) grid in
WGS84, European Commission Joint Research Centre (Pesaresi & Politis 2023), licence CC BY 4.0.
  https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_BUILT_H_GLOBE_R2023A/
The global file is a cloud-optimised GeoTIFF on AWS Open Data (registry.opendata.aws/ghs-built-h); we read
only the window covering the grid, through HTTP range requests, never the whole 6 GB file.

Per building:
  * a real (mapped) height from OpenStreetMap/Overture is kept as it is;
  * otherwise h = ANBH(pixel) * clamp((area / median footprint area in that pixel) ** 0.25, 0.7, 1.5),
    so a big block in a pixel of villas stands a little taller than its neighbours, clamped to 3-250 m and
    rounded to whole storeys of 3.3 m;
  * pixels with no GHSL value keep 0 (the page then uses its one- or two-storey default and says so).

Height byte, encoding "v2" (the old encoding, 0.5 m units, could not go above 127.5 m):
  0 = unknown; 1..200 = value * 0.5 m (0.5-100 m); 201..255 = 100 + (value - 200) * 2.75 m (up to 251.25 m).
"""

from __future__ import annotations

import json
import math
import statistics
import struct
from collections import defaultdict

from . import DATA_DIR, REPO_DIR
from .grid import OUT_FILE

GHSL_URL = ("https://jrc-ghsl.s3.eu-central-1.amazonaws.com/ghs-built-h-anbh/r2023a/4326/3asec/2018/"
            "GHS_BUILT_H_ANBH_E2018_GLOBE_R2023A_4326_3ss_V1_0.tif")
GHSL_CITATION = ("Pesaresi M., Politis P. (2023): GHS-BUILT-H R2023A - GHS building height, derived from AW3D30, "
                 "SRTM30, and Sentinel2 composite (2018). European Commission, Joint Research Centre (JRC), "
                 "doi:10.2905/85005901-3A49-48DD-9D19-6261354F56FE. CC BY 4.0.")
WEB_JSON = REPO_DIR / "web" / "public" / "data" / "buildings.json"
BLD_FILE = DATA_DIR / "processed" / "grid" / "buildings.json"
GRID_DIR = REPO_DIR / "web" / "public" / "grid"
M_PER_DEG = 111_320.0
STOREY_M = 3.3
H_MIN, H_MAX = 3.0, 250.0


def encode_height(h: float) -> int:
    """Height in metres -> byte, encoding v2 (0 = unknown)."""
    if not h or h <= 0:
        return 0
    if h <= 100.0:
        return max(1, min(200, round(h * 2)))
    return max(201, min(255, 200 + round((h - 100.0) / 2.75)))


def decode_height(v: int) -> float:
    """Byte -> height in metres, encoding v2 (0 = unknown)."""
    if v <= 0:
        return 0.0
    return v * 0.5 if v <= 200 else 100.0 + (v - 200) * 2.75


def estimate_height(anbh: float, area: float, median_area: float) -> float:
    """Height of one building from the GHSL net height of its pixel and its footprint vs the pixel's median.

    Returns 0 when the pixel has no usable GHSL value."""
    if not (anbh > 0 and math.isfinite(anbh)) or area <= 0 or median_area <= 0:
        return 0.0
    k = min(1.5, max(0.7, (area / median_area) ** 0.25))
    h = min(H_MAX, max(H_MIN, anbh * k))
    return round(max(1, round(h / STOREY_M)) * STOREY_M, 1)


def read_ghsl(bbox: tuple[float, float, float, float]):
    """(array, transform) of ANBH metres over bbox (lon0, lat0, lon1, lat1), read by HTTP range requests."""
    import numpy as np
    import rasterio
    from rasterio.windows import from_bounds

    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif"):
        with rasterio.open("/vsicurl/" + GHSL_URL) as src:
            win = from_bounds(*bbox, transform=src.transform).round_offsets().round_lengths()
            arr = src.read(1, window=win, boundless=True, fill_value=0).astype("float32")
            nod = src.nodata
            if nod is not None:
                arr[arr == nod] = 0
            arr[~np.isfinite(arr)] = 0
            print("GHSL window", arr.shape, "max", float(arr.max()), "nodata", nod)
            return arr, src.window_transform(win)


def main() -> None:
    meta = json.loads(WEB_JSON.read_text(encoding="utf-8"))
    old_enc = meta.get("height_encoding") != "v2"
    grid = json.loads(OUT_FILE.read_text(encoding="utf-8"))
    cells = {c["id"]: c for c in grid["cells"] if c.get("heightmap")}
    used = [cells[k] for k in meta["cells"] if k in cells]
    h = 0.13
    bbox = (min(c["lon"] for c in used) - h, min(c["lat"] for c in used) - h,
            max(c["lon"] for c in used) + h, max(c["lat"] for c in used) + h)
    arr, tr = read_ghsl(bbox)
    inv = ~tr
    rows_n, cols_n = arr.shape

    files: dict[str, bytearray] = {}
    real = est = default = 0
    hist: dict[str, int] = defaultdict(int)
    for cid, e in meta["cells"].items():
        c = cells[cid]
        buf = files.setdefault(e["file"], bytearray((GRID_DIR / e["file"]).read_bytes()))
        cos0 = math.cos(math.radians(c["lat"]))
        recs = []
        for i in range(e["count"]):
            o = e["offset"] + i * 10
            x, z, ln, wd, ang, hv = struct.unpack_from("<hhHHBB", buf, o)
            lon = c["lon"] + x / (M_PER_DEG * cos0)
            lat = c["lat"] - z / M_PER_DEG
            col, row = inv * (lon, lat)
            row, col = int(math.floor(row)), int(math.floor(col))
            anbh = float(arr[row, col]) if 0 <= row < rows_n and 0 <= col < cols_n else 0.0
            recs.append((o, (ln / 10) * (wd / 10), hv, (row, col), anbh))
        areas: dict[tuple[int, int], list[float]] = defaultdict(list)
        for _, area, _, px, _ in recs:
            areas[px].append(area)
        med = {px: statistics.median(v) for px, v in areas.items()}
        for o, area, hv, px, anbh in recs:
            if hv:
                hm = hv / 2 if old_enc else decode_height(hv)
                real += 1
            else:
                hm = estimate_height(anbh, area, med[px])
                if hm > 0:
                    est += 1
                else:
                    default += 1
            if hm > 0:
                hist["<10" if hm < 10 else "10-20" if hm < 20 else "20-40" if hm < 40 else "40-80" if hm < 80 else "80+"] += 1
            buf[o + 9] = encode_height(hm)
    for name, buf in files.items():
        (GRID_DIR / name).write_bytes(bytes(buf))
    print(f"real {real}, estimated {est}, default {default}; histogram {dict(hist)}")
    meta.update({
        "height_encoding": "v2",
        "layout": "<hhHHBB: x m, z m, length dm, width dm, angle deg, height byte v2 "
                  "(0 = unknown; 1-200 = v*0.5 m; 201-255 = 100 + (v-200)*2.75 m)",
        "heights": {"real": real, "estimated": est, "default": default, "histogram_m": dict(hist),
                    "method": "mapped height when present; otherwise GHSL ANBH x clamp((area/median area in pixel)^0.25, "
                              "0.7, 1.5), clamped 3-250 m, rounded to 3.3 m storeys",
                    "source": GHSL_CITATION, "url": GHSL_URL},
    })
    text = json.dumps(meta, separators=(",", ":")) + "\n"
    WEB_JSON.write_text(text, encoding="utf-8")
    BLD_FILE.write_text(text, encoding="utf-8")


if __name__ == "__main__":
    main()
