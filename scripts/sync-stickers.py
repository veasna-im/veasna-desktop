#!/usr/bin/env python3
"""Copies the released built-in sticker packs (veasna-core PROTOCOL §5.6) from a checkout of
veasna-im/stickers into the apps (src/stickers/builtin). Usage: scripts/sync-stickers.py <stickers checkout> [<commit>]

Only packs with "release": true are copied. Every file is checked against its SHA-256 and size
in index.json, and the commit is written to builtin.json, so a bundle can be traced back."""
import hashlib, json, os, shutil, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TARGETS = [
    os.path.join(ROOT, "src/stickers/builtin"),
]


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    src = os.path.abspath(sys.argv[1])
    commit = subprocess.check_output(["git", "-C", src, "rev-parse", "HEAD"], text=True).strip()
    if len(sys.argv) > 2 and not commit.startswith(sys.argv[2]):
        sys.exit(f"{src} is at {commit}, not {sys.argv[2]}")
    index = json.load(open(os.path.join(src, "index.json"), encoding="utf-8"))
    packs = []
    for p in index["packs"]:
        if not p.get("release"):
            continue
        stickers = []
        for s in p["stickers"]:
            data = open(os.path.join(src, s["file"]), "rb").read()
            if hashlib.sha256(data).hexdigest() != s["sha256"] or len(data) != s["size"]:
                sys.exit(f"{s['file']} doesn't match index.json")
            stickers.append({k: s[k] for k in ("id", "sha256", "size", "w", "h", "emoji", "keywords")})
        packs.append({
            "id": p["id"], "version": p["version"], "title": p["title"], "icon": p["icon"],
            "credit": p["credit"], "licence": p["licence"], "licence_url": p["licence_url"],
            "stickers": stickers,
        })
    out = {"source": "https://github.com/veasna-im/stickers", "commit": commit, "packs": packs}
    for t in TARGETS:
        if os.path.isdir(t):
            shutil.rmtree(t)
        os.makedirs(t)
        for p in packs:
            os.makedirs(os.path.join(t, p["id"]))
            for s in p["stickers"]:
                shutil.copyfile(os.path.join(src, "packs", p["id"], s["id"] + ".webp"),
                                os.path.join(t, p["id"], s["id"] + ".webp"))
        with open(os.path.join(t, "builtin.json"), "w", encoding="utf-8") as f:
            json.dump(out, f, ensure_ascii=False, indent=1)
            f.write("\n")
        print(f"{os.path.relpath(t, ROOT)}: {', '.join(p['id'] for p in packs)} from {commit[:12]}")


main()
