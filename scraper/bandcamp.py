"""Your Bandcamp feed: new releases from artists and labels you follow, plus what the fans
you follow are buying. Needs your Bandcamp login cookie (identity) as a GitHub secret.

Also: lookup() finds a digital version on Bandcamp for vinyl seen at the shops."""
import datetime
import os
import re
import time

from .common import clean, days_ago, genre_groups, item, log, norm, session, similar, today, USER_AGENTS

API = "https://bandcamp.com/api"


def _headers(identity=None):
    h = {"User-Agent": "bandcamp-api/1.0", "Accept": "application/json, text/plain, */*"}
    if identity:
        h["Cookie"] = f"identity={identity}"
    return h


def _art(story):
    if story.get("item_art_id"):
        return f"https://f4.bcbits.com/img/a{story['item_art_id']}_16.jpg"
    return story.get("item_art_url") or ""


def _story_day(text):
    try:
        return datetime.datetime.strptime(text, "%d %b %Y %H:%M:%S %Z").date().isoformat()
    except (TypeError, ValueError):
        return ""


def parse_feed(data, include_fan_purchases=True, follows=None):
    follows = follows or {}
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
        note = f"New from {clean(s.get('band_name'))}" if kind == "nr" else (f"Bought by {who}" if who else "Bought by a fan you follow")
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
        band = clean(s.get("band_name"))
        artist, title, label = band, clean(s.get("item_title") or s.get("album_title")), ""
        price = s.get("price")
        currency = s.get("currency") or ""
        sym = {"GBP": "£", "EUR": "€", "USD": "$"}.get(currency, currency + " " if currency else "")
        out[sid] = item(
            "bandcamp", sid,
            artist=artist, title=title, label=label,
            url=s.get("item_url"), cover=_art(s),
            price=f"{sym}{price:g}" if isinstance(price, (int, float)) and price else "",
            formats=["vinyl", "digital"] if s.get("item_type") == "p" else ["digital"],
            tags=genre_groups(*tag_names), raw_tags=tag_names[:6], tracks=track_list,
            embed=embed if len(embed) > 1 else None, note=note,
            pre=bool(s.get("is_preorder")) or None, story_date=s.get("story_date"),
            bc={"from": band, "fromId": s.get("band_id"), "isLabel": False, "day": _story_day(s.get("story_date")),
                "fan": kind != "nr", "raw_title": title},
        )
    return list(out.values()), stories.get("oldest_story_date")


def scrape(cfg, state):
    raw = os.environ.get("BANDCAMP_IDENTITY", "").strip()
    if not raw:
        raise RuntimeError("BANDCAMP_IDENTITY secret is not set, so your Bandcamp feed was skipped")
    # accept a whole copied cookie row ("identity <value> .bandcamp.com ...") as well as the bare value
    parts = re.split(r"\s+", raw.replace("identity=", "identity "))
    identity = parts[1] if parts[0].lower() == "identity" and len(parts) > 1 else parts[0]
    if not identity.isascii() or len(identity) < 20:
        raise RuntimeError("The BANDCAMP_IDENTITY secret doesn't look like a Bandcamp cookie value")
    r = session.get(f"{API}/fan/2/collection_summary", headers=_headers(identity), timeout=30)
    r.raise_for_status()
    fan_id = (r.json() or {}).get("fan_id")
    if not fan_id:
        raise RuntimeError("Bandcamp didn't recognise the login cookie; it may have expired")
    follows = fetch_follows(identity, fan_id)
    state["bc_follows"] = follows
    by_id = {f["id"]: f for f in follows}
    older_than = int(time.time())
    found = {}
    for _ in range(int(cfg.get("pages", 3))):
        log(f"bandcamp: feed older than {older_than}")
        r = session.post("https://bandcamp.com/fan_dash_feed_updates", headers=_headers(identity),
                         data={"fan_id": str(fan_id), "older_than": str(older_than)}, timeout=30)
        r.raise_for_status()
        items, oldest = parse_feed(r.json(), cfg.get("include_fan_purchases", True), by_id)
        for it in items:
            if it["id"] in found and it.get("note", "").startswith("Bought by") and found[it["id"]].get("note", "").startswith("Bought by"):
                continue
            found.setdefault(it["id"], it)
        if not oldest or oldest >= older_than:
            break
        older_than = int(oldest)
        time.sleep(1.2)
    items = list(found.values())
    settle_labels(items, follows)
    return items


LABEL_WORDS = re.compile(r"\b(records|recordings|recs|label|audio|tapes|discs?|disques|editions?|productions|imprint|wax|vinyl|"
                         r"music|sounds?|publishing|distribution|dubplates|plates|collective|rec)\b\.?", re.I)


def looks_like_label(name):
    return bool(LABEL_WORDS.search(name or ""))


def settle_labels(items, follows):
    """Bandcamp doesn't say which follows are labels, so guess: a label-ish name, or releases
    that are mostly titled 'Other Artist - Title'. Then split those titles into artist and title."""
    by_acct = {}
    for it in items:
        by_acct.setdefault(it["bc"]["from"], []).append(it)
    guessed = {}
    for acct, its in by_acct.items():
        a = norm(acct)
        others = 0
        for it in its:
            raw = it["bc"].get("raw_title") or it["title"]
            if " - " in raw and a and a not in norm(raw.split(" - ", 1)[0]):
                others += 1
        guessed[acct] = looks_like_label(acct) or (others / len(its) >= 0.6)
    for it in items:
        acct = it["bc"]["from"]
        is_label = guessed.get(acct, False)
        it["bc"]["isLabel"] = is_label
        raw = it["bc"].pop("raw_title", None) or it["title"]
        left, sep, right = raw.partition(" - ")
        if is_label:
            it["label"] = acct
            if sep:
                it["artist"], it["title"] = clean(left), clean(right)
            elif it["artist"] == acct and not raw.lower().startswith(("various", "va ")):
                it["artist"] = acct
        elif sep and norm(left) == norm(acct):
            it["title"] = clean(right)
    for f in follows:
        f["label"] = guessed.get(f["name"], looks_like_label(f["name"]))


def fetch_follows(identity, fan_id):
    """Everyone you follow on Bandcamp: artists and labels, with their page addresses."""
    out, token = [], f"{int(time.time())}:0:a::"
    for _ in range(20):
        r = session.post(f"{API}/fancollection/1/following_bands", headers=_headers(identity),
                         json={"fan_id": fan_id, "older_than_token": token, "count": 200}, timeout=30)
        if not r.ok:
            log(f"  couldn't read your follows ({r.status_code})")
            break
        data = r.json() or {}
        rows = data.get("followeers") or []
        for f in rows:
            sub = (f.get("url_hints") or {}).get("subdomain")
            out.append({"id": f.get("band_id"), "name": clean(f.get("name")), "label": bool(f.get("is_label")),
                        "url": f"https://{sub}.bandcamp.com" if sub and re.fullmatch(r"[a-z0-9-]+", sub) else ""})
        if not data.get("more_available") or not rows or not rows[-1].get("token"):
            break
        token = rows[-1]["token"]
        time.sleep(0.8)
    log(f"bandcamp: you follow {len(out)} artists and labels")
    return out


# ---------------------------------------------------------------- digital lookup

_search_note = {}


def _search(q):
    """Bandcamp's public search: the website's own search API first, then the app's."""
    q = q.replace(",", " ")
    tries = [
        ("POST", f"{API}/bcsearch_public_api/1/autocomplete_elastic",
         {"json": {"search_text": q, "search_filter": "a", "full_page": False, "fan_id": None}}),
        ("GET", f"{API}/fuzzysearch/1/app_autocomplete",
         {"params": {"q": q, "param_with_locations": "true"}, "headers": {"User-Agent": "bandcamp-api/1.0"}}),
    ]
    problems = []
    for method, url, kw in tries:
        headers = _headers()
        headers.update(kw.pop("headers", {}))
        r = session.request(method, url, headers=headers, timeout=20, **kw)
        try:
            data = r.json() or {}
        except ValueError:
            problems.append(f"{url.rsplit('/', 1)[-1]}: {r.status_code} {r.headers.get('content-type', '')} {r.text[:80]!r}")
            continue
        results = (data.get("auto") or {}).get("results") or data.get("results") or []
        out = []
        for res in results:
            link = res.get("item_url_path") or res.get("url") or ""
            if link.startswith("/"):
                link = (res.get("item_url_root") or "").rstrip("/") + link
            out.append({"type": res.get("type"), "id": res.get("id"), "name": res.get("name"),
                        "band_name": res.get("band_name"), "url": link})
        return out
    if not _search_note:
        _search_note["shown"] = True
        log("  bandcamp search gave no usable answer: " + " | ".join(problems))
    raise RuntimeError("no usable answer from Bandcamp search")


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
    done = fails = 0
    for rel in releases:
        if fails >= 3:
            log("  bandcamp search isn't answering; stopping the digital lookup for this run")
            break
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
            fails += 1
            continue
        fails = 0
        entry = {"d": today()}
        if m:
            entry.update({"u": m.get("url") or m.get("item_url_path"), "n": clean(m.get("name")), "b": clean(m.get("band_name"))})
            entry["album" if m.get("type") == "a" else "track"] = m.get("id")
            rel["digital"] = {k: v for k, v in entry.items() if k != "d"}
        cache[key] = entry
        time.sleep(0.8)
    log(f"bandcamp lookup: searched {done} releases")
