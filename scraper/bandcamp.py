"""Your Bandcamp feed: new releases from artists and labels you follow, plus what the fans
you follow are buying. Needs your Bandcamp login cookie (identity) as a GitHub secret.

Also: lookup() finds a digital version on Bandcamp for vinyl seen at the shops."""
import os
import time

from .common import clean, days_ago, genre_groups, item, log, norm, session, similar, today, USER_AGENTS

API = "https://bandcamp.com/api"


def _headers(identity=None):
    h = {"User-Agent": USER_AGENTS[0], "Accept": "application/json, text/plain, */*"}
    if identity:
        h["Cookie"] = f"identity={identity}"
    return h


def _art(story):
    if story.get("item_art_id"):
        return f"https://f4.bcbits.com/img/a{story['item_art_id']}_16.jpg"
    return story.get("item_art_url") or ""


def parse_feed(data, include_fan_purchases=True):
    stories = (data.get("stories") or {})
    tracks = {t.get("track_id"): t for t in stories.get("track_list") or []}
    fans = data.get("fan_info") or {}
    out = {}
    for s in stories.get("entries") or []:
        kind = s.get("story_type")
        if kind != "nr" and not include_fan_purchases:
            continue
        ttype = s.get("tralbum_type") or s.get("item_type") or "a"
        tid = s.get("tralbum_id") or s.get("item_id")
        sid = f"{ttype}{tid}"
        fan = fans.get(str(s.get("fan_id"))) or fans.get(s.get("fan_id")) or {}
        who = clean(fan.get("name") or fan.get("username"))
        note = "New from someone you follow" if kind == "nr" else (f"Bought by {who}" if who else "Bought by a fan you follow")
        if sid in out:
            if who and kind != "nr" and who not in out[sid].get("note", ""):
                out[sid]["note"] = out[sid]["note"] + f", {who}" if out[sid].get("note", "").startswith("Bought by") else f"Bought by {who}"
            continue
        ft = s.get("featured_track")
        trk = tracks.get(ft) or {}
        stream = (trk.get("streaming_url") or {}).get("mp3-128")
        track_list = [{"n": clean(trk.get("title") or s.get("featured_track_title")), "u": stream, "bc": 1}] if stream else []
        album_id = s.get("album_id") or (tid if ttype == "a" else None)
        embed = {"t": "bc"}
        if album_id:
            embed["album"] = album_id
        if ft:
            embed["track"] = ft
        elif ttype == "t":
            embed["track"] = tid
        tag_names = [clean(t.get("name")) for t in (s.get("tags") or []) if t.get("name")]
        price = s.get("price")
        currency = s.get("currency") or ""
        sym = {"GBP": "£", "EUR": "€", "USD": "$"}.get(currency, currency + " " if currency else "")
        out[sid] = item(
            "bandcamp", sid,
            artist=clean(s.get("band_name")), title=clean(s.get("item_title") or s.get("album_title")),
            url=s.get("item_url"), cover=_art(s),
            price=f"{sym}{price:g}" if isinstance(price, (int, float)) and price else "",
            formats=["vinyl", "digital"] if s.get("item_type") == "p" else ["digital"],
            tags=genre_groups(*tag_names), raw_tags=tag_names[:6], tracks=track_list,
            embed=embed if len(embed) > 1 else None, note=note,
            pre=bool(s.get("is_preorder")) or None, story_date=s.get("story_date"),
        )
    return list(out.values()), stories.get("oldest_story_date")


def scrape(cfg, state):
    identity = os.environ.get("BANDCAMP_IDENTITY", "").strip()
    if not identity:
        raise RuntimeError("BANDCAMP_IDENTITY secret is not set, so your Bandcamp feed was skipped")
    r = session.get(f"{API}/fan/2/collection_summary", headers=_headers(identity), timeout=30)
    r.raise_for_status()
    fan_id = (r.json() or {}).get("fan_id")
    if not fan_id:
        raise RuntimeError("Bandcamp didn't recognise the login cookie; it may have expired")
    older_than = int(time.time())
    found = {}
    for _ in range(int(cfg.get("pages", 3))):
        log(f"bandcamp: feed older than {older_than}")
        r = session.post("https://bandcamp.com/fan_dash_feed_updates", headers=_headers(identity),
                         data={"fan_id": str(fan_id), "older_than": str(older_than)}, timeout=30)
        r.raise_for_status()
        items, oldest = parse_feed(r.json(), cfg.get("include_fan_purchases", True))
        for it in items:
            if it["id"] in found and it.get("note", "").startswith("Bought by") and found[it["id"]].get("note", "").startswith("Bought by"):
                continue
            found.setdefault(it["id"], it)
        if not oldest or oldest >= older_than:
            break
        older_than = int(oldest)
        time.sleep(1.2)
    return list(found.values())


# ---------------------------------------------------------------- digital lookup

def _search(q):
    r = session.get(f"{API}/fuzzysearch/1/app_autocomplete", params={"q": q.replace(",", " "), "param_with_locations": "true"},
                    headers=_headers(), timeout=20)
    r.raise_for_status()
    return (r.json() or {}).get("results") or []


def best_match(results, artist, title, label=""):
    na, nt, nl = norm(artist), norm(title, title=True), norm(label)
    best, best_score = None, 0.0
    for res in results:
        if res.get("type") not in ("a", "t"):
            continue
        rn = norm(res.get("name"), title=True)
        rb = norm(res.get("band_name"))
        t_score = similar(rn, nt)
        if nt and nt in rn and len(nt) >= 4:
            t_score = max(t_score, 0.9)
        a_score = similar(rb, na)
        if na == "various" or (nl and similar(rb, nl) > 0.85):   # label pages host many artists
            a_score = max(a_score, 0.8 if (na in rn or na == "various" or not na) else 0.7)
        if na and na in rn:
            a_score = max(a_score, 0.8)
        score = t_score * 0.6 + a_score * 0.4
        if t_score >= 0.85 and a_score >= 0.65 and score > best_score:
            best, best_score = res, score
    return best


def lookup(releases, state, cfg):
    """Look for Bandcamp versions of releases that no shop lists as digital."""
    if not cfg.get("enabled", True):
        return
    cache = state.setdefault("bandcamp_lookup", {})
    retry = int(cfg.get("retry_after_days", 14))
    budget = int(cfg.get("max_per_run", 100))
    done = 0
    for rel in releases:
        if rel.get("digital") or any("digital" in o["formats"] for o in rel["offers"]) or any(o["shop"] == "bandcamp" for o in rel["offers"]):
            continue
        key = rel["k"]
        hit = cache.get(key)
        if hit and (hit.get("u") or days_ago(hit.get("d")) < retry):
            if hit.get("u"):
                rel["digital"] = {k: v for k, v in hit.items() if k != "d"}
            continue
        if done >= budget:
            continue
        done += 1
        try:
            results = _search(f"{rel['artist']} {rel['title']}".strip())
            m = best_match(results, rel["artist"], rel["title"], rel.get("label", ""))
        except Exception as e:
            log(f"  bandcamp search failed for {rel['artist']} - {rel['title']}: {e}")
            continue
        entry = {"d": today()}
        if m:
            entry.update({"u": m.get("url") or m.get("item_url_path"), "n": clean(m.get("name")), "b": clean(m.get("band_name"))})
            entry["album" if m.get("type") == "a" else "track"] = m.get("id")
            rel["digital"] = {k: v for k, v in entry.items() if k != "d"}
        cache[key] = entry
        time.sleep(0.8)
    log(f"bandcamp lookup: searched {done} releases")
