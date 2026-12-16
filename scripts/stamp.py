#!/usr/bin/env python3
"""Fingerprint every JS module so browsers never mix old and new files after an update.

Rewrites the import map in index.html (Game Night) and recap.html (stats recap): each module URL gets ?v=<content hash>,
so a changed file always loads fresh while unchanged files stay cached.
Run before committing:  python3 scripts/stamp.py
"""
import hashlib, json, re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
def v(p): return hashlib.sha1(p.read_bytes()).hexdigest()[:8]

imports = {"three": f"./vendor/three.module.js?v={v(ROOT / 'vendor/three.module.js')}"}
for p in sorted((ROOT / "js").rglob("*.js")):
    rel = "./" + p.relative_to(ROOT).as_posix()
    imports[rel] = f"{rel}?v={v(p)}"
tag = '<script type="importmap">' + json.dumps({"imports": imports}, separators=(",", ":")) + "</script>"

for page, entry in (("recap.html", "js/main.js"), ("index.html", "js/game/game.js")):
    f = ROOT / page
    s = f.read_text()
    s = re.sub(r'<script type="importmap">.*?</script>', lambda m: tag, s, count=1, flags=re.S)
    # load the entry through the map so it is fingerprinted too
    s = re.sub(r'<script type="module"( src="[^"]*")?>(?:import "[^"]*";)?</script>',
               f'<script type="module">import "./{entry}";</script>', s, count=1)
    f.write_text(s)
print(f"Stamped {len(imports)} modules")
