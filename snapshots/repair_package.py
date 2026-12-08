"""Package a production point cloud (downloaded with the 3dtrees CLI) for a Dataset
whose COPC file on the NAS is corrupt: copy its metadata.json and point it at the new file."""
import hashlib, json, sys
from pathlib import Path
src, folder = Path(sys.argv[1]), Path(sys.argv[2])
meta = json.loads((src / folder.name / "metadata.json").read_text())
cloud = next(folder.glob("point-cloud-with-predictions-*.laz"))
h = hashlib.sha256()
with cloud.open("rb") as f:
    for b in iter(lambda: f.read(1 << 24), b""): h.update(b)
meta["copc"] = {**(meta.get("copc") or {}), "file_name": cloud.name, "sha256": h.hexdigest(), "replaced_from": "3dtrees download point-cloud-with-predictions (NAS COPC corrupt)"}
meta["segmentanytree_attribute"] = "PredInstance_SAT"
(folder / "metadata.json").write_text(json.dumps(meta, indent=1))
print(folder.name, h.hexdigest()[:12])
