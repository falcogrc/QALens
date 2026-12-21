#!/bin/sh
set -eu
cd "$(dirname "$0")"

python3 - <<'PY'
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

manifest = Path("manifest.json")
version = json.loads(manifest.read_text(encoding="utf-8"))["version"]
target = Path("dist") / f"QALens-{version}.zip"
target.parent.mkdir(exist_ok=True)
sources = (p for p in Path("src").rglob("*") if p.suffix in {".js", ".css", ".html"})
with ZipFile(target, "w", ZIP_DEFLATED) as archive:
    archive.write(manifest)
    archive.write("icons/error.svg")
    for path in sorted(Path("icons").glob("*.png")) + sorted(sources):
        archive.write(path)
print(target)
PY
