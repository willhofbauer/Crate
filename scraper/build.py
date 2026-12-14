"""Nightly run: collect every shop, merge the same record across shops, look for digital
versions, and write docs/data/feed.json for the app."""
import datetime
import json
import os
import sys
import traceback

from . import bandcamp, boomkat, decks, dnr, dubwise, hardwax, honestjons, idlehands, juno, meditations, oneeyewitness, phonica, rana, rubadub, teq, translate, yoyaku, zophar
from .common import ROOT, days_ago, genre_groups, log, release_key, today

SOURCES = {
    "hardwax": hardwax, "juno": juno, "phonica": phonica, "boomkat": boomkat, "dubwise": dubwise,
    "idlehands": idlehands, "decks": decks, "honestjons": honestjons, "yoyaku": yoyaku, "meditations": meditations, "rubadub": rubadub, "rana": rana, "teq": teq, "dnr": dnr, "oneeyewitness": oneeyewitness,
    "bandcamp": bandcamp,
}
# when shops disagree on spelling, trust them in this order
PRIORITY = ["hardwax", "honestjons", "idlehands", "rana", "phonica", "boomkat", "dubwise", "rubadub", "dnr", "oneeyewitness", "yoyaku", "decks", "teq", "meditations", "bandcamp", "juno"]
FEED = os.path.join(ROOT, "docs", "data", "feed.json")
STATE = os.path.join(ROOT, "data", "state.json")


def load(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def save(path, data, pretty=False):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        if pretty:
            json.dump(data, f, ensure_ascii=False, indent=1)
        else:
            json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def group(items):
    """One card per record, with an offer per shop that has it."""
    by_key = {}
    for it in items:
        if not it.get("title"):
            continue
        k = release_key(it.get("artist", ""), it["title"])
        by_key.setdefault(k, []).append(it)

    releases = []
    for k, its in by_key.items():
        its.sort(key=lambda i: PRIORITY.index(i["shop"]) if i["shop"] in PRIORITY else 99)

        def pick(field):
            for i in its:
                if i.get(field):
                    return i[field]
            return ""

        with_tracks = sorted(its, key=lambda i: (-len([t for t in i.get("tracks", []) if not t.get("bc")]), -len(i.get("tracks", []))))
        tags = set()
        for i in its:
            tags.update(i.get("tags") or [])
            tags.update(genre_groups(*(i.get("raw_tags") or [])))
        rel = {
            "k": k,
            "artist": pick("artist"),
            "title": pick("title"),
            "label": pick("label"),
            "cat": pick("cat"),
            "cover": pick("cover"),
            "blurb": pick("blurb"),
            "tags": sorted(tags),
            "raw": sorted({t for i in its for t in (i.get("raw_tags") or [])})[:6],
            "first": min(i.get("first_seen", today()) for i in its),
            "tracks": with_tracks[0].get("tracks", []) if with_tracks else [],
            "offers": [{
                "shop": i["shop"], "url": i.get("url", ""), "price": i.get("price", ""),
                "formats": i.get("formats", []), "fmt": i.get("fmt", ""),
                **({"soldout": 1} if i.get("soldout") else {}), **({"pre": 1} if i.get("pre") else {}),
            } for i in its],
        }
        for i in its:
            if i.get("bc"):
                rel["bc"] = i["bc"]
            if i.get("embed"):
                rel.setdefault("embeds", []).append(i["embed"])
            if i.get("note"):
                rel["note"] = i["note"]
        if not rel["tracks"]:
            for i in its:  # Bandcamp's own stream, if nothing else
                if i.get("tracks"):
                    rel["tracks"] = i["tracks"]
                    break
        releases.append(rel)
    releases.sort(key=lambda r: (r["first"], len(r["tracks"]) > 0), reverse=True)
    return releases


def dry_run(cfg, names):
    """Try some shops and print what they gave, without saving anything."""
    state = load(STATE, {})
    for name in names:
        scfg = (cfg.get("shops") or {}).get(name, {})
        log(f"--- {scfg.get('name', name)} (dry run)")
        try:
            got = SOURCES[name].scrape(scfg, state)
        except Exception as e:
            traceback.print_exc()
            log(f"    FAILED: {e}")
            continue
        with_clips = sum(1 for g in got if g.get("tracks"))
        with_embed = sum(1 for g in got if g.get("embed"))
        log(f"    {len(got)} listings, {with_clips} with clips, {with_embed} with players")
        for g in got[:3]:
            t = g.get("tracks") or []
            log("    " + json.dumps({k: g.get(k) for k in ("artist", "title", "label", "cat", "price", "fmt", "tags", "cover", "url", "embed")}, ensure_ascii=False)[:600])
            log(f"      {len(t)} tracks, first: {t[0] if t else None}")


def main():
    only = [a for a in sys.argv[1:] if not a.startswith("-")]
    cfg = load(os.path.join(ROOT, "config.json"), {})
    if "--dry" in sys.argv:
        dry_run(cfg, only or list(SOURCES))
        return
    state = load(STATE, {})
    pool = state.setdefault("items", {})          # every listing seen in the last keep_days
    status = {"run": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"), "shops": {}}

    for name, mod in SOURCES.items():
        scfg = (cfg.get("shops") or {}).get(name, {})
        if not scfg.get("enabled", True):
            for iid in [i for i, it in pool.items() if it["shop"] == name]:
                del pool[iid]          # a shop switched off leaves the feed
            continue
        if only and name not in only:
            continue
        log(f"--- {scfg.get('name', name)}")
        try:
            got = mod.scrape(scfg, state)
            new = 0
            for it in got:
                old = pool.get(it["id"])
                it["first_seen"] = old.get("first_seen", today()) if old else today()
                it["last_seen"] = today()
                new += 0 if old else 1
                pool[it["id"]] = it
            status["shops"][name] = {"ok": True, "found": len(got), "new": new}
            if not got:
                status["shops"][name]["ok"] = False
                status["shops"][name]["error"] = "Found nothing; the page layout may have changed"
            log(f"    {len(got)} listings, {new} new")
        except Exception as e:
            traceback.print_exc()
            status["shops"][name] = {"ok": False, "error": str(e)[:300]}

    keep = int(cfg.get("keep_days", 30))
    shop_keep = {k: int(v.get("keep_days", keep)) for k, v in (cfg.get("shops") or {}).items()}
    for iid in [i for i, it in pool.items() if days_ago(it.get("first_seen")) > shop_keep.get(it["shop"], keep)]:
        del pool[iid]

    releases = group(list(pool.values()))

    # Boomkat clips: only for records no other shop has clips for
    bk = cfg.get("shops", {}).get("boomkat", {})
    if bk.get("enabled", True) and (not only or "boomkat" in only):
        need = {r["k"] for r in releases if not r["tracks"] and any(o["shop"] == "boomkat" for o in r["offers"])}
        cands = [it for it in pool.values() if it["shop"] == "boomkat" and release_key(it.get("artist", ""), it.get("title", "")) in need]
        cands.sort(key=lambda i: i.get("first_seen", ""), reverse=True)
        try:
            boomkat.enrich_audio(cands, state, int(bk.get("audio_lookups_per_run", 25)))
            releases = group(list(pool.values()))
        except Exception as e:
            traceback.print_exc()
            status["shops"].setdefault("boomkat", {})["clips_error"] = str(e)[:200]

    try:
        bandcamp.lookup(releases, state, cfg.get("digital_lookup", {}))
    except Exception as e:
        traceback.print_exc()
        status["digital_lookup_error"] = str(e)[:200]

    try:
        translate.translate_releases(releases, state, cfg.get("translate", {}))
    except Exception as e:
        traceback.print_exc()
        status["translate_error"] = str(e)[:200]

    # tidy the caches so the state file doesn't grow forever
    live = {r["k"] for r in releases}
    state["bandcamp_lookup"] = {k: v for k, v in state.get("bandcamp_lookup", {}).items() if k in live or days_ago(v.get("d")) < 60}
    state["boomkat_audio"] = {k: v for k, v in state.get("boomkat_audio", {}).items() if k in pool}

    releases = releases[: int(cfg.get("max_releases", 3000))]
    status["releases"] = len(releases)
    save(FEED, {"updated": status["run"], "status": status, "shops": {k: v.get("name", k) for k, v in cfg.get("shops", {}).items()},
                "follows": [{"name": f["name"], "label": f["label"], "url": f["url"]} for f in state.get("bc_follows", [])],
                "browse": [{"name": v.get("name", k), "url": v["browse"]} for k, v in cfg.get("shops", {}).items()
                           if v.get("browse") and (not v.get("enabled", True) or "turns away" in status["shops"].get(k, {}).get("error", ""))], "releases": releases})
    # the Games tab's lists of every game on Zophar's Domain, refreshed weekly
    try:
        zophar.update(cfg.get("games", {}), state, os.path.join(ROOT, "docs", "data", "games"))
    except Exception:
        log("games: " + traceback.format_exc(limit=2))
    save(STATE, state)
    log(f"wrote {len(releases)} releases to {FEED}")
    bad = [k for k, v in status["shops"].items() if not v.get("ok")]
    if bad:
        log("problems with: " + ", ".join(bad))


if __name__ == "__main__":
    main()
