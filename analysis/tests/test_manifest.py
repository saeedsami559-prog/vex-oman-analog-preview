import json

from analog import manifest


def test_committed_manifest_matches_the_files():
    committed = json.loads(manifest.OUT.read_text(encoding="utf-8"))
    assert manifest.drift(committed, manifest.build()) == [], "run: python -m analog.manifest"


def test_every_file_has_an_origin_and_drift_is_caught():
    fresh = manifest.build()
    assert all(e["source"] != "not recorded" for e in fresh["files"])
    assert all(len(e["sha256"]) == 64 for e in fresh["files"])
    changed = json.loads(json.dumps(fresh))
    changed["files"][0]["sha256"] = "0" * 64
    del changed["files"][1]
    assert manifest.drift(changed, fresh) == sorted([fresh["files"][0]["path"], fresh["files"][1]["path"]])
