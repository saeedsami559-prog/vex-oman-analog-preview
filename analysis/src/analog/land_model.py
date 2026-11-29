"""VEX Land: an explainable model of where people in Oman have actually built.

    python -m analog.land_model          # offline, reads the grid atlases already in web/public

Idea: Oman's 615,453 mapped buildings (Overture Maps) are real answers to "is this land good to build on?".
We describe every ~217 m pixel of the country by terrain, flood, access and heat features computed from
NASA and partner data, label the pixel "built" when a building footprint falls in it, and fit a
generalised additive logistic model (one learned curve per feature). Because the model is additive, the
browser can show exactly how much each feature pushed a plot's score up or down.

It is a screening aid, not an engineering survey: it learns where people *chose* to build, which mixes
suitability with history and access, and it says nothing about soil strength or land ownership.

Writes:
  web/public/grid/land_NN.png        same atlas positions as layers_NN.png (128 px, ~217 m)
                                     R = model score as a percentile of Oman's land (0-255 = 0-100 %)
                                     G = upstream drainage area, 20 * log10(km2 + 0.01) + 40, clipped 0-255
  web/public/data/land_model.json    bins, learned weights, groups, validation, parity checks
"""

from __future__ import annotations

import heapq
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import maximum_filter, minimum_filter, uniform_filter
from scipy.spatial import cKDTree

REPO_DIR = Path(__file__).resolve().parents[3]
PUB = REPO_DIR / "web" / "public"
GRID_JSON = PUB / "data" / "oman_grid.json"
LAYERS_JSON = PUB / "data" / "cell_layers.json"
BLD_JSON = PUB / "data" / "buildings.json"
PLACES_JSON = PUB / "data" / "oman_places.json"
OUT_JSON = PUB / "data" / "land_model.json"
M = 111320.0
ATLAS_SIDE = 8
SEED = 7

# name, group, unit, English label, Arabic label
FEATURES = [
    ("slope", "terrain", "deg", "Slope", "الانحدار"),
    ("relief", "terrain", "m", "Height range within 650 m", "فرق الارتفاع حول الأرض"),
    ("tpi", "flood", "m", "Height above the surroundings", "الارتفاع عن المنطقة المحيطة"),
    ("drain", "flood", "km2", "Upstream drainage area (wadi)", "مساحة التصريف من الأعلى (الوادي)"),
    ("water", "flood", "%", "Surface water seen since 1984", "مياه سطحية رُصدت منذ 1984"),
    ("elev", "climate", "m", "Elevation", "الارتفاع عن سطح البحر"),
    ("heat", "climate", "°C", "Hottest month ground temperature", "حرارة الأرض في أشد الشهور"),
    ("town", "access", "km", "Distance to the nearest town", "المسافة إلى أقرب تجمع سكاني"),
    ("paved", "access", "km", "Distance to the nearest paved road", "المسافة إلى أقرب طريق معبّد"),
    ("track", "access", "km", "Distance to the nearest road or track", "المسافة إلى أقرب طريق أو مسار ترابي"),
]
N_BINS = 10
# Rare, long-tailed features get fixed edges so the wadis and wet spots are not lost inside one quantile bin.
FIXED_BINS = {
    "water": [0.5, 5.0, 25.0, 60.0],                                 # % of years with surface water
    "drain": [-1.5, -1.0, -0.5, 0.0, 0.5, 1.0, 1.5, 2.0],            # log10 upstream km2: 0.03 ... 100 km2
}


# ---------------------------------------------------------------- terrain helpers
def heights(atlas: np.ndarray, col: int, row: int, px: int) -> np.ndarray:
    t = atlas[row * px:(row + 1) * px, col * px:(col + 1) * px].astype(np.float64)
    return t[..., 0] * 256 + t[..., 1] + t[..., 2] / 256 - 32768


def _njit(f):
    try:
        from numba import njit
    except ImportError:  # pragma: no cover - pure Python fallback is slow but correct
        return f
    return njit(cache=False)(f)


def _fill(z):
    """Priority-flood depression filling with a tiny epsilon (Barnes et al. 2014), so water always finds a way out:
    the heightmaps are stored in whole metres, which leaves wide flat floors and pits that would stop D8 routing."""
    h, w = z.shape
    out = z.copy()
    seen = np.zeros((h, w), dtype=np.bool_)
    heap = [(0.0, 0)]
    heap.pop()
    for r in range(h):
        for c in range(w):
            if r == 0 or c == 0 or r == h - 1 or c == w - 1:
                heapq.heappush(heap, (out[r, c], r * w + c))
                seen[r, c] = True
    eps = 1e-3
    while heap:
        v, idx = heapq.heappop(heap)
        r = idx // w
        c = idx % w
        for dr in (-1, 0, 1):
            for dc in (-1, 0, 1):
                rr = r + dr
                cc = c + dc
                if rr < 0 or rr >= h or cc < 0 or cc >= w or seen[rr, cc]:
                    continue
                seen[rr, cc] = True
                if out[rr, cc] <= v:
                    out[rr, cc] = v + eps
                heapq.heappush(heap, (out[rr, cc], rr * w + cc))
    return out


def _acc(z):
    h, w = z.shape
    order = np.argsort(-z.ravel())
    acc = np.ones(h * w)
    for idx in order:
        r = idx // w
        c = idx % w
        best = 0.0
        br = -1
        bc = -1
        for dr in (-1, 0, 1):
            for dc in (-1, 0, 1):
                if dr == 0 and dc == 0:
                    continue
                rr = r + dr
                cc = c + dc
                if rr < 0 or rr >= h or cc < 0 or cc >= w:
                    continue
                dist = 1.4142135 if dr != 0 and dc != 0 else 1.0
                drop = (z[r, c] - z[rr, cc]) / dist
                if drop > best:
                    best = drop
                    br = rr
                    bc = cc
        if br >= 0:
            acc[br * w + bc] += acc[idx]
    return acc.reshape(h, w)


_FILL = None
_ACC = None


def d8_accumulation(z: np.ndarray) -> np.ndarray:
    """Number of pixels draining through each pixel: light smoothing, depression filling, then D8 steepest descent."""
    from scipy.ndimage import gaussian_filter

    global _FILL, _ACC
    if _FILL is None:
        _FILL, _ACC = _njit(_fill), _njit(_acc)
    return _ACC(_FILL(gaussian_filter(z.astype(np.float64), 0.8)))


def down2(a: np.ndarray, how: str = "mean") -> np.ndarray:
    b = a.reshape(a.shape[0] // 2, 2, a.shape[1] // 2, 2)
    return b.max(axis=(1, 3)) if how == "max" else b.mean(axis=(1, 3))


def point_in_polys(lon: np.ndarray, lat: np.ndarray, polys: list) -> np.ndarray:
    from matplotlib.path import Path as MPath

    inside = np.zeros(lon.shape, dtype=bool)
    pts = np.column_stack([lon.ravel(), lat.ravel()])
    for poly in polys:
        inside |= MPath(np.asarray(poly[0])).contains_points(pts).reshape(lon.shape)
    return inside


# ---------------------------------------------------------------- per-cell features
def cell_features(c: dict, hd: np.ndarray, lay: np.ndarray, roads: np.ndarray | None,
                  towns: cKDTree, heat: float) -> dict[str, np.ndarray]:
    hm = c["heightmap"]
    px = hm["px"]  # 128
    res_hd = hm["size_km"] * 1000 / 256
    z = hd
    gy, gx = np.gradient(z, res_hd)
    slope = np.degrees(np.arctan(np.hypot(gx, gy)))
    relief = maximum_filter(z, size=7) - minimum_filter(z, size=7)
    tpi = z - uniform_filter(z, size=29)
    acc = d8_accumulation(z) * (res_hd ** 2) / 1e6  # km2
    f = {
        "slope": down2(slope),
        "relief": down2(relief, "max"),
        "tpi": down2(tpi),
        "drain": down2(acc, "max"),
        "elev": down2(z),
        "water": maximum_filter(lay[..., 1].astype(np.float64), size=3),
        "heat": np.full((px, px), heat),
    }
    if roads is not None:
        f["paved"] = roads[..., 0].astype(np.float64) / 10.0
        f["track"] = roads[..., 1].astype(np.float64) / 10.0
    half = hm["size_km"] * 500.0
    step = hm["size_km"] * 1000.0 / px
    off = -half + step * (np.arange(px) + 0.5)
    xx, yy = np.meshgrid(off, off)
    lat = c["lat"] - yy / M
    lon = c["lon"] + xx / (M * math.cos(math.radians(c["lat"])))
    d, _ = towns.query(np.column_stack([(lon.ravel() - 57) * M * math.cos(math.radians(21.5)), lat.ravel() * M]))
    f["town"] = (d / 1000).reshape(px, px)
    f["_lat"], f["_lon"], f["_x"], f["_y"] = lat, lon, xx, yy
    return f


def built_mask(c: dict, bld: dict, px: int) -> np.ndarray:
    e = bld["cells"].get(c["id"])
    out = np.zeros((px, px), dtype=bool)
    if not e:
        return out
    raw = np.frombuffer((PUB / "grid" / e["file"]).read_bytes()[e["offset"]:e["offset"] + 10 * e["count"]],
                        dtype=np.dtype([("x", "<i2"), ("z", "<i2"), ("l", "<u2"), ("w", "<u2"), ("a", "u1"), ("h", "u1")]))
    half = c["heightmap"]["size_km"] * 500.0
    step = c["heightmap"]["size_km"] * 1000.0 / px
    ci = ((raw["x"].astype(np.float64) + half) / step).astype(int)
    ri = ((raw["z"].astype(np.float64) + half) / step).astype(int)
    ok = (ci >= 0) & (ci < px) & (ri >= 0) & (ri < px)
    out[ri[ok], ci[ok]] = True
    return out


# ---------------------------------------------------------------- model
def make_bins(x: np.ndarray, n: int, name: str = "") -> np.ndarray:
    if name in FIXED_BINS:
        return np.array(FIXED_BINS[name])
    q = np.unique(np.quantile(x, np.linspace(0, 1, n + 1)[1:-1]))
    return q


def encode(X: np.ndarray, bins: list[np.ndarray]) -> np.ndarray:
    cols = []
    for j, b in enumerate(bins):
        k = np.searchsorted(b, X[:, j], side="right")
        oh = np.zeros((len(X), len(b) + 1), dtype=np.float32)
        oh[np.arange(len(X)), k] = 1
        cols.append(oh)
    return np.hstack(cols)


def fit_gam(X: np.ndarray, y: np.ndarray, bins: list[np.ndarray], C: float = 0.5):
    from sklearn.linear_model import LogisticRegression

    lr = LogisticRegression(C=C, max_iter=2000)
    lr.fit(encode(X, bins), y)
    w = lr.coef_[0]
    out, k = [], 0
    for b in bins:
        out.append(w[k:k + len(b) + 1].copy())
        k += len(b) + 1
    return float(lr.intercept_[0]), out


def gam_logit(X: np.ndarray, intercept: float, bins, weights) -> np.ndarray:
    s = np.full(len(X), intercept)
    for j, (b, w) in enumerate(zip(bins, weights)):
        s += w[np.searchsorted(b, X[:, j], side="right")]
    return s


def auc(y: np.ndarray, s: np.ndarray) -> float:
    from sklearn.metrics import roc_auc_score

    return float(roc_auc_score(y, s))


def main() -> None:
    grid = json.loads(GRID_JSON.read_text(encoding="utf-8"))
    layers = json.loads(LAYERS_JSON.read_text(encoding="utf-8"))["cells"]
    bld = json.loads(BLD_JSON.read_text(encoding="utf-8"))
    bld["cells"] = dict(bld["cells"]) if isinstance(bld["cells"], list) else bld["cells"]
    places = json.loads(PLACES_JSON.read_text(encoding="utf-8"))
    t = np.array([(p[3], p[2]) for p in places["towns"]])
    towns = cKDTree(np.column_stack([(t[:, 0] - 57) * M * math.cos(math.radians(21.5)), t[:, 1] * M]))
    border = places["border"]["coordinates"]
    have_roads = (PUB / "grid" / "roads_00.png").exists()
    feats = [f for f in FEATURES if have_roads or f[0] not in ("paved", "track")]
    names = [f[0] for f in feats]
    print("features:", names)

    cache: dict[str, np.ndarray] = {}

    def atlas(name: str) -> np.ndarray:
        if name not in cache:
            cache[name] = np.asarray(Image.open(PUB / "grid" / name).convert("RGB"))
        return cache[name]

    rows_X, rows_y, rows_g, keep = [], [], [], []
    per_cell = {}
    for c in grid["cells"]:
        hm = c["heightmap"]
        px = hm["px"]
        idx = hm["atlas"].replace("atlas_", "")
        hd = heights(atlas("hd_" + idx), hm["col"], hm["row"], 256)
        lay = atlas("layers_" + idx)[hm["row"] * px:(hm["row"] + 1) * px, hm["col"] * px:(hm["col"] + 1) * px]
        rd = None
        if have_roads:
            rd = atlas("roads_" + idx)[hm["row"] * px:(hm["row"] + 1) * px, hm["col"] * px:(hm["col"] + 1) * px]
        lc = layers.get(c["id"], {})
        heat = max(lc.get("lst_day") or [45.0])
        f = cell_features(c, hd, lay, rd, towns, heat)
        # this cell's own footprint, on land, not open water
        wx = 0.125 * M * math.cos(math.radians(c["lat"]))
        own = (np.abs(f["_x"]) <= wx) & (np.abs(f["_y"]) <= 0.125 * M)
        land = point_in_polys(f["_lon"], f["_lat"], border) & (lay[..., 0] != 80) & (lay[..., 0] != 0)
        y = built_mask(c, bld, px)
        X = np.column_stack([f[n].ravel() for n in names])
        per_cell[c["id"]] = (X, land.ravel(), hm)
        m = (own & land).ravel()
        rows_X.append(X[m])
        rows_y.append(y.ravel()[m])
        # spatial folds: 1-degree blocks
        rows_g.append(np.full(m.sum(), (int(c["lat"]) * 7 + int(c["lon"])) % 5))
    X = np.vstack(rows_X)
    y = np.concatenate(rows_y).astype(np.int8)
    g = np.concatenate(rows_g)
    X[:, names.index("drain")] = np.log10(X[:, names.index("drain")] + 0.01)
    print(f"pixels {len(y):,}  built {y.sum():,} ({y.mean() * 100:.2f}%)")

    rng = np.random.default_rng(SEED)
    pos = np.flatnonzero(y == 1)
    neg = rng.choice(np.flatnonzero(y == 0), size=min(len(pos) * 4, (y == 0).sum()), replace=False)
    sub = np.concatenate([pos, neg])
    Xs, ys, gs = X[sub], y[sub], g[sub]

    # spatial cross-validation: GAM vs a black-box gradient-boosting reference
    from sklearn.ensemble import HistGradientBoostingClassifier

    cv_gam, cv_gbm = [], []
    for k in range(5):
        tr, te = gs != k, gs == k
        if ys[te].sum() < 50:
            continue
        bins = [make_bins(Xs[tr, j], N_BINS, names[j]) for j in range(len(names))]
        b0, w = fit_gam(Xs[tr], ys[tr], bins)
        cv_gam.append(auc(ys[te], gam_logit(Xs[te], b0, bins, w)))
        gb = HistGradientBoostingClassifier(max_iter=300, learning_rate=0.08, random_state=SEED).fit(Xs[tr], ys[tr])
        cv_gbm.append(auc(ys[te], gb.predict_proba(Xs[te])[:, 1]))
    print("spatial CV AUC  GAM", np.round(cv_gam, 3), " GBM", np.round(cv_gbm, 3))

    bins = [make_bins(Xs[:, j], N_BINS, names[j]) for j in range(len(names))]
    b0, w = fit_gam(Xs, ys, bins)
    # centre each curve on its land-weighted mean so a contribution reads "vs a typical Omani pixel"
    for j in range(len(names)):
        k = np.searchsorted(bins[j], X[:, j], side="right")
        mean = float(np.bincount(k, minlength=len(w[j])) @ w[j] / len(k))
        w[j] = w[j] - mean
        b0 += mean
    s_all = gam_logit(X, b0, bins, w)
    pct_edges = np.quantile(s_all, np.linspace(0, 1, 101))

    # importance: spread of each learned curve over land
    imp = {}
    for j, n in enumerate(names):
        k = np.searchsorted(bins[j], X[:, j], side="right")
        imp[n] = float(np.std(w[j][k]))

    # atlases: score percentile + drainage strength
    atl: dict[str, Image.Image] = {}
    for cid, (Xc, land, hm) in per_cell.items():
        Xc = Xc.copy()
        drain_raw = Xc[:, names.index("drain")].copy()
        Xc[:, names.index("drain")] = np.log10(drain_raw + 0.01)
        s = gam_logit(Xc, b0, bins, w)
        pc = np.searchsorted(pct_edges, s) .clip(0, 100)
        px = hm["px"]
        rgb = np.zeros((px * px, 3), dtype=np.uint8)
        rgb[:, 0] = np.where(land, np.round(pc * 2.55), 0).astype(np.uint8)
        rgb[:, 1] = np.clip(np.round(20 * np.log10(drain_raw + 0.01) + 40), 0, 255).astype(np.uint8)
        key = hm["atlas"].replace("atlas_", "land_")
        if key not in atl:
            atl[key] = Image.new("RGB", (ATLAS_SIDE * px,) * 2)
        atl[key].paste(Image.fromarray(rgb.reshape(px, px, 3), "RGB"), (hm["col"] * px, hm["row"] * px))
    for key, img in atl.items():
        img.save(PUB / "grid" / key, "PNG", optimize=True)

    # parity checks for the browser implementation
    pick = rng.choice(len(X), 12, replace=False)
    checks = [{"x": [round(float(v), 4) for v in X[i]], "logit": round(float(s_all[i]), 5)} for i in pick]

    spec = {
        "about": "Generalised additive logistic model of where buildings stand in Oman (Overture Maps 2026-10-21.0) "
                 "against terrain, flood, heat and access features at ~217 m. Screening aid, not a survey.",
        "features": [{"name": n, "group": gp, "unit": u, "en": en, "ar": ar,
                      "transform": "log10(x + 0.01)" if n == "drain" else None,
                      "bins": [round(float(v), 5) for v in bins[j]],
                      "weights": [round(float(v), 5) for v in w[j]],
                      "importance": round(imp[n], 4)}
                     for j, (n, gp, u, en, ar) in enumerate(feats)],
        "intercept": round(b0, 5),
        "percentile_edges": [round(float(v), 5) for v in pct_edges],
        "validation": {
            "method": "5-fold spatial cross-validation by 1-degree blocks, built pixels vs 4x unbuilt pixels",
            "auc_gam": [round(v, 3) for v in cv_gam], "auc_gam_mean": round(float(np.mean(cv_gam)), 3),
            "auc_boosting_reference": [round(v, 3) for v in cv_gbm],
            "auc_boosting_mean": round(float(np.mean(cv_gbm)), 3),
            "pixels": int(len(y)), "built_pixels": int(y.sum()),
        },
        "atlas": "land_NN.png: R = score percentile x 2.55 (0 = sea / no data), G = 20*log10(drain km2 + 0.01) + 40",
        "pixel_m": round(grid["cells"][0]["heightmap"]["size_km"] * 1000 / 128, 1),
        "checks": checks,
    }
    OUT_JSON.write_text(json.dumps(spec, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(spec["validation"], indent=1))
    print("importance:", sorted(imp.items(), key=lambda kv: -kv[1]))


if __name__ == "__main__":
    main()
