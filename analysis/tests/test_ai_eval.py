import numpy as np

from analog import ai_eval


def _data(seed=0):
    rng = np.random.default_rng(seed)
    X_cells = rng.normal(size=(60, 6))
    X_ex = rng.normal(size=(8, 6))
    ex = [{"id": f"e{i}", "bodies": ["moon"] if i < 5 else ["mars"], "x": X_ex[i].tolist()} for i in range(8)]
    return X_cells, X_ex, ex


def test_hidden_example_never_influences_its_own_fold():
    X_cells, X_ex, _ = _data()
    idx = [0, 1, 2, 3, 4]
    _, cells = ai_eval.fold_scores(X_cells, X_ex, idx, hide=2)
    moved = X_ex.copy()
    moved[2] = moved[2] + 50.0  # change only the hidden example, drastically
    _, cells2 = ai_eval.fold_scores(X_cells, moved, idx, hide=2)
    assert np.allclose(cells, cells2)  # the cells' scores (and so the percentile scale) do not see it


def test_the_published_method_did_leak():
    X_cells, X_ex, _ = _data()
    idx = [0, 1, 2, 3, 4]
    _, cells = ai_eval.fold_scores(X_cells, X_ex, idx, hide=2, leak=True)
    moved = X_ex.copy()
    moved[2] = moved[2] + 50.0
    _, cells2 = ai_eval.fold_scores(X_cells, moved, idx, hide=2, leak=True)
    assert not np.allclose(cells, cells2)


def test_percentile_and_summary():
    assert ai_eval.percentile(0.5, np.array([0.1, 0.4, 0.5, 0.9])) == 50.0
    s = ai_eval.summarise([95, 91, 10, 99, 50], np.random.default_rng(1))
    assert s["top10_count"] == 3 and s["median_pct"] == 91.0
    assert s["median_ci95"][0] <= s["median_pct"] <= s["median_ci95"][1]


def test_fixed_seed_reproduces_the_table():
    X_cells, _, ex = _data()
    a = ai_eval.evaluate(X_cells, ex, seed=7)
    b = ai_eval.evaluate(X_cells, ex, seed=7)
    assert a == b
    assert set(a["bodies"]["moon"]["methods"]) == {"model_before", "model", "terrain_only", "climate_only", "nearest_one", "random"}
