"""A stronger, honest test of the VEX Scout AI (python -m analog.ai_eval).

The question: if we hide one of the places space agencies chose, does the model still find it Moon- or
Mars-like? We score the hidden place with the remaining examples and see what share of Oman's cells it
beats (its percentile; >= 90 means it would land in the top 10 %).

What this module fixes and adds
--------------------------------
1. Leak-free folds. The published leave-one-out (scout_ai.enrich) standardised the features with a mean and
   standard deviation that included the hidden example, and compared it with cell scores computed from ALL
   examples, the hidden one included. Here every fold recomputes the scale without the hidden example and
   rescores the cells with the remaining examples only. Both versions are reported ("before" / "after").
2. Baselines on exactly the same folds: random, terrain only, climate only, nearest single example (k = 1).
3. For each body: median percentile, share in the top 10 %, and a bootstrap 95 % interval (fixed seed).
   n = 10 per body is small; the intervals show how small.
4. Failure analysis and one hypothesis, tested rather than assumed: "Mars analog" mixes different kinds of
   place (desert, volcanic, cave, ancient-life geology), so one similarity to all of them may not suit every
   kind. The kinds are the team's grouping from each site's Atlas description (KINDS below), not a source.

Nothing here changes the live model: features, k and weights stay as they are. A pre-stated alternative that
does better on the same folds is reported as a proposal only.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Callable

import numpy as np

from . import REPO_DIR
from .scout_ai import FEATURES, K, examples, predict, vector

GRID_FILE = REPO_DIR / "web" / "public" / "data" / "oman_grid.json"
OUT_JSON = REPO_DIR / "web" / "public" / "data" / "ai_eval.json"
OUT_MD = REPO_DIR / "docs" / "ai-eval.md"
SEED = 20261226
N_BOOT = 10_000
TOP = 90.0  # percentile for "top 10 %"

# The team's grouping of the Mars examples by kind of place, read from their Atlas descriptions.
KINDS = {
    "atacama": "desert", "mdrs": "desert", "death_valley": "desert", "dhofar_amadee18": "desert",
    "black_point": "volcanic", "lanzarote": "volcanic", "hiseas": "volcanic",
    "supramonte": "cave",
    "rio_tinto": "life_geology", "pilbara": "life_geology",
}
TERRAIN = [0, 1, 2]
CLIMATE = [3, 4, 5]


def percentile(score: float, cell_scores: np.ndarray) -> float:
    """Share (%) of cells that score strictly below `score` (the published beats_pct)."""
    return 100.0 * float(np.mean(cell_scores < score))


def load() -> tuple[np.ndarray, list[dict[str, Any]]]:
    grid = json.loads(GRID_FILE.read_text(encoding="utf-8"))
    usable = [c for c in grid["cells"] if c.get("env")]
    return np.array([vector(c, c["env"]) for c in usable]), examples()


def _scale(X: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    return X.mean(axis=0), np.maximum(X.std(axis=0), 1e-6)


def fold_scores(X_cells: np.ndarray, X_ex: np.ndarray, body_idx: list[int], hide: int, *, cols: list[int] | None = None,
                k: int = K, leak: bool = False) -> tuple[float, np.ndarray]:
    """Score of the hidden example `hide` (an index into X_ex) and of every cell, for one fold.

    leak=False (the honest fold): the scale is computed from the cells and every example except the hidden one,
    and only the remaining examples of the body score the cells and the hidden place.
    leak=True reproduces the published method: scale from everything, cells scored with every example.
    """
    cols = cols if cols is not None else list(range(X_ex.shape[1]))
    keep = [i for i in range(len(X_ex)) if leak or i != hide]
    mean, std = _scale(np.vstack([X_cells, X_ex[keep]]))
    z = lambda X: ((X - mean) / std)[:, cols]  # noqa: E731
    Zc, Ze = z(X_cells), z(X_ex)
    train = [i for i in body_idx if i != hide]
    scorers = body_idx if leak else train
    Zt = Ze[scorers]
    cells = np.array([predict(zc, Zt, k)["score"] for zc in Zc])
    hidden = predict(Ze[hide], Ze[train], k)["score"]
    return hidden, cells


def summarise(pcts: list[float], rng: np.random.Generator) -> dict[str, Any]:
    a = np.array(pcts)
    boots = rng.choice(a, size=(N_BOOT, len(a)), replace=True)
    med, top = np.median(boots, axis=1), np.mean(boots >= TOP, axis=1)
    return {
        "n": len(a),
        "median_pct": round(float(np.median(a)), 1),
        "top10_share": round(float(np.mean(a >= TOP)), 3),
        "top10_count": int(np.sum(a >= TOP)),
        "median_ci95": [round(float(np.percentile(med, 2.5)), 1), round(float(np.percentile(med, 97.5)), 1)],
        "top10_ci95": [round(float(np.percentile(top, 2.5)), 3), round(float(np.percentile(top, 97.5)), 3)],
    }


Method = Callable[[int], tuple[float, np.ndarray]]


def evaluate(X_cells: np.ndarray, ex: list[dict[str, Any]], seed: int = SEED) -> dict[str, Any]:
    X_ex = np.array([e["x"] for e in ex])
    out: dict[str, Any] = {"seed": seed, "bootstrap": N_BOOT, "top_pct": TOP, "features": FEATURES, "k": K,
                           "cells": int(len(X_cells)), "bodies": {}}
    for body in ("moon", "mars"):
        idx = [i for i, e in enumerate(ex) if body in e["bodies"]]
        rng_random = np.random.default_rng(seed)
        methods: dict[str, Method] = {
            "model_before": lambda h: fold_scores(X_cells, X_ex, idx, h, leak=True),
            "model": lambda h: fold_scores(X_cells, X_ex, idx, h),
            "terrain_only": lambda h: fold_scores(X_cells, X_ex, idx, h, cols=TERRAIN),
            "climate_only": lambda h: fold_scores(X_cells, X_ex, idx, h, cols=CLIMATE),
            "nearest_one": lambda h: fold_scores(X_cells, X_ex, idx, h, k=1),
            # random: every cell and the hidden place get an independent uniform score
            "random": lambda h: (float(rng_random.random()), rng_random.random(len(X_cells))),
        }
        rows: dict[str, Any] = {}
        per_site: dict[str, dict[str, float]] = {ex[h]["id"]: {} for h in idx}
        for name, fn in methods.items():
            pcts = []
            for h in idx:
                s, cells = fn(h)
                p = round(percentile(s, cells), 1)
                per_site[ex[h]["id"]][name] = p
                pcts.append(p)
            rows[name] = summarise(pcts, np.random.default_rng(seed + 1))
        hidden_p = {ex[h]["id"]: round(100 * fold_scores(X_cells, X_ex, idx, h)[0], 1) for h in idx}
        out["bodies"][body] = {"methods": rows, "sites": per_site, "hidden_p": hidden_p}
    out["kinds"] = kinds_test(X_cells, ex, X_ex)
    return out


def kinds_test(X_cells: np.ndarray, ex: list[dict[str, Any]], X_ex: np.ndarray) -> dict[str, Any]:
    """Hypothesis: a Mars place is found better by the examples of its own kind than by all of them.

    For each hidden Mars example whose kind has at least one other member, score it (and the cells) with only
    the other members of its kind (k = min(3, members)), on the same honest folds, and compare percentiles.
    """
    idx = [i for i, e in enumerate(ex) if "mars" in e["bodies"]]
    rows = []
    for h in idx:
        kind = KINDS.get(ex[h]["id"])
        same = [i for i in idx if i != h and KINDS.get(ex[i]["id"]) == kind]
        if not same:
            rows.append({"id": ex[h]["id"], "kind": kind, "same_kind": None, "note": "only member of its kind"})
            continue
        all_s, all_c = fold_scores(X_cells, X_ex, idx, h)
        kin_s, kin_c = fold_scores(X_cells, X_ex, same + [h], h, k=min(K, len(same)))
        rows.append({"id": ex[h]["id"], "kind": kind, "all": round(percentile(all_s, all_c), 1),
                     "same_kind": round(percentile(kin_s, kin_c), 1), "n_kind": len(same)})
    tested = [r for r in rows if r["same_kind"] is not None]
    better = sum(1 for r in tested if r["same_kind"] > r["all"])
    return {"kinds": KINDS, "rows": rows, "tested": len(tested), "better_with_kind": better,
            "basis": "team grouping from the Atlas descriptions; exploratory, tiny groups"}


def to_markdown(r: dict[str, Any]) -> str:
    names = {"model_before": "Model, published method (leaky)", "model": "Model, honest folds",
             "terrain_only": "Terrain only", "climate_only": "Climate only", "nearest_one": "Nearest single example (k = 1)",
             "random": "Random"}
    lines = ["# VEX Scout AI: leave-one-out test with baselines", "",
             f"Generated by `cd analysis && PYTHONPATH=src python -m analog.ai_eval` (seed {r['seed']}, "
             f"{r['bootstrap']} bootstrap resamples, {r['cells']} cells). n = 10 examples per body is small: read the intervals.", ""]
    for body, b in r["bodies"].items():
        lines += [f"## {body.title()}", "", "| Method | Median percentile (95 % CI) | In top 10 % (95 % CI) |", "|---|---|---|"]
        for k, m in b["methods"].items():
            lines.append(f"| {names[k]} | {m['median_pct']} ({m['median_ci95'][0]}–{m['median_ci95'][1]}) | "
                         f"{m['top10_count']}/{m['n']} ({round(100*m['top10_ci95'][0])}–{round(100*m['top10_ci95'][1])} %) |")
        lines += ["", "| Site | " + " | ".join(names[k] for k in b["methods"]) + " |", "|---" * (len(b["methods"]) + 1) + "|"]
        for sid, v in b["sites"].items():
            lines.append(f"| {sid} | " + " | ".join(str(v[k]) for k in b["methods"]) + " |")
        lines.append("")
    kt = r["kinds"]
    lines += ["## Hypothesis: Mars analogs are different kinds of place", "",
              f"Kinds are the team's grouping ({kt['basis']}). Each hidden Mars example is scored with only the other "
              f"examples of its kind and compared with all Mars examples, on the same honest folds.", "",
              "| Site | Kind | All Mars examples | Same kind only |", "|---|---|---|---|"]
    for row in kt["rows"]:
        lines.append(f"| {row['id']} | {row['kind']} | {row.get('all', '–')} | {row['same_kind'] if row['same_kind'] is not None else '– (' + row['note'] + ')'} |")
    lines += ["", f"Better with its own kind: {kt['better_with_kind']} of {kt['tested']} testable sites.", ""]
    return "\n".join(lines)


def publish_validation(r: dict[str, Any]) -> None:
    """Write the honest leave-one-out into the published grid. Only the validation figures change."""
    from .scout_ai import LOO_METHOD, OUT_FILE, WEB_FILE

    for path in (Path(WEB_FILE), Path(OUT_FILE)):
        if not path.exists():
            continue
        grid = json.loads(path.read_text(encoding="utf-8"))
        for body, b in r["bodies"].items():
            v = grid["ai"]["validation"][body]
            for row in v["leave_one_out"]:
                row["beats_pct"] = b["sites"][row["id"]]["model"]
                row["p"] = b["hidden_p"][row["id"]]
            v["method"] = LOO_METHOD
        path.write_text(json.dumps(grid, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


def main() -> None:
    X_cells, ex = load()
    r = evaluate(X_cells, ex)
    publish_validation(r)
    OUT_JSON.write_text(json.dumps(r, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    Path(OUT_MD).write_text(to_markdown(r), encoding="utf-8")
    print(to_markdown(r))


if __name__ == "__main__":
    main()
