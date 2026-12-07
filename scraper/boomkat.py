"""Boomkat (Manchester). Listings are plain HTML; clips load by script, so a headless
browser opens each new release page once, presses play, and notes the audio it fetches."""
import re

from bs4 import BeautifulSoup

from .common import browser, clean, days_ago, dump_debug, formats_from_text, get, item, log, new_page, today

BASE = "https://boomkat.com"
REL_RE = re.compile(r"^(?:https://boomkat\.com)?/artists/([^/]+)/releases/([^/]+)/([^/?#]+)/?$")
AUDIO_RE = re.compile(r"https?://[^\s\"'<>]+?\.(?:mp3|m4a|aac|ogg)(?:\?[^\s\"'<>]*)?", re.I)


def _container(link):
    node = link
    for _ in range(7):
        if node.parent is None:
            break
        node = node.parent
        if node.find("a", href=re.compile(r"^(https://boomkat\.com)?/labels/")):
            return node
    return node


def parse(page_html, listing=""):
    soup = BeautifulSoup(page_html, "html.parser")
    seen, out = set(), []
    for a in soup.find_all("a", href=REL_RE):
        m = REL_RE.match(a["href"])
        artist_slug, rid, _ = m.groups()
        if rid in seen:
            continue
        seen.add(rid)
        box = _container(a)
        title = ""
        for t in box.find_all("a", href=REL_RE):
            if REL_RE.match(t["href"]).group(2) == rid and clean(t.get_text()):
                title = clean(t.get_text())
                break
        artist_a = box.find("a", href=re.compile(rf"^(https://boomkat\.com)?/artists/{re.escape(artist_slug)}/?$"))
        artist = clean(artist_a.get_text()) if artist_a else artist_slug.replace("-", " ").title()
        label_a = box.find("a", href=re.compile(r"^(https://boomkat\.com)?/labels/"))
        genres = [clean(g.get_text()) for g in box.find_all("a", href=re.compile(r"^(https://boomkat\.com)?/genres/"))]
        img = None
        for i in box.find_all("img"):
            src = i.get("src") or i.get("data-src") or ""
            if "images.boomkat.com" in src:
                img = src
                break
        text = clean(box.get_text(" "))
        blurbs = []
        for p in box.find_all(["p", "div", "span"]):
            cls = " ".join(p.get("class", [])).lower()
            if p.name != "p" and not re.search(r"desc|blurb|review|summary|text|copy", cls):
                continue
            t = clean(p.get_text(" "))
            link_text = sum(len(clean(a.get_text())) for a in p.find_all("a"))
            if len(t) > 60 and link_text < len(t) * 0.3:
                blurbs.append(t)
        fmts = formats_from_text(text)
        if listing.endswith("download") and "digital" not in fmts:
            fmts.append("digital")
        if listing.endswith("vinyl") and "vinyl" not in fmts:
            fmts.insert(0, "vinyl")
        href = a["href"] if a["href"].startswith("http") else BASE + a["href"]
        out.append(item(
            "boomkat", rid,
            artist=artist, title=title, label=clean(label_a.get_text()) if label_a else "",
            url=href, cover=img or "", blurb=blurbs[0] if blurbs else "",
            formats=fmts or ["vinyl"], raw_tags=genres,
            note="Reissue" if "Reissue" in text else ("Back in stock" if "Back in Stock" in text else None),
        ))
    return out


def scrape(cfg, state):
    results = {}
    for listing in cfg.get("listings", ["format_vinyl"]):
        for p in range(1, int(cfg.get("pages", 1)) + 1):
            url = f"{BASE}/new-releases/{listing}" + (f"?page={p}" if p > 1 else "")
            log(f"boomkat: {url}")
            try:
                page = get(url, referer=BASE + "/").text
            except Exception as e:
                log(f"  failed: {e}")
                if "403" in str(e):
                    raise RuntimeError("This shop turns away automatic requests, so it was skipped")
                break
            found = parse(page, listing)
            if not found:
                if p == 1:
                    dump_debug(f"boomkat_{listing}.html", page)
                break
            for it in found:
                if it["id"] in results:
                    results[it["id"]]["formats"] = sorted(set(results[it["id"]]["formats"]) | set(it["formats"]), reverse=True)
                else:
                    results[it["id"]] = it
    # attach clips found on earlier runs
    cache = state.setdefault("boomkat_audio", {})
    for it in results.values():
        hit = cache.get(it["id"])
        if hit and hit.get("tracks"):
            it["tracks"] = hit["tracks"]
    return list(results.values())


def _sniff(page, url, max_tracks=8):
    """Open a release page, press its play buttons, and collect the audio it requests."""
    heard = []

    def on_request(req):
        if req.resource_type == "media" or AUDIO_RE.match(req.url):
            if req.url not in heard:
                heard.append(req.url)

    page.on("request", on_request)
    try:
        page.goto(url, timeout=60000, wait_until="domcontentloaded")
        page.wait_for_timeout(2500)
        html = page.content()
        for u in AUDIO_RE.findall(html):
            if u not in heard:
                heard.append(u)
        names = []
        soup = BeautifulSoup(html, "html.parser")
        for a in soup.find_all("a", href=re.compile(r"/tracks/[^/]+/")):
            n = clean(a.get_text())
            if n and n not in names:
                names.append(n)
        if not heard:
            buttons = page.locator(
                "[class*='play-button' i]:visible, [class*='playbutton' i]:visible, [class*='btn-play' i]:visible, "
                "[class*='track-play' i]:visible, [class*='play-track' i]:visible, button[aria-label*='play' i]:visible, "
                "button[title*='play' i]:visible, [data-action*='play' i]:visible")
            count = min(buttons.count(), max_tracks)
            for i in range(count):
                try:
                    buttons.nth(i).click(timeout=3000)
                    page.wait_for_timeout(1500)
                except Exception:
                    continue
        tracks = [{"n": names[i] if i < len(names) else f"Track {i + 1}", "u": u} for i, u in enumerate(heard[:max_tracks])]
        if not tracks and not names:
            dump_debug(f"boomkat_release_{url.rsplit('/', 2)[-2]}.html", html)
        return tracks
    finally:
        page.remove_listener("request", on_request)


def enrich_audio(items, state, limit):
    """Find clips for Boomkat listings that no other shop has clips for. A few per run, cached."""
    cache = state.setdefault("boomkat_audio", {})
    todo = [it for it in items if not it.get("tracks") and (
        it["id"] not in cache or (not cache[it["id"]].get("tracks") and days_ago(cache[it["id"]].get("d")) > 10))]
    todo = todo[:limit]
    if not todo:
        return
    log(f"boomkat: looking for clips on {len(todo)} release pages")
    pw, b = browser()
    try:
        page = new_page(b)
        for it in todo:
            try:
                tracks = _sniff(page, it["url"])
            except Exception as e:
                log(f"  {it['url']}: {e}")
                tracks = []
            cache[it["id"]] = {"tracks": tracks, "d": today()}
            if tracks:
                it["tracks"] = tracks
            log(f"  {len(tracks)} clips: {it['artist']} - {it['title']}")
    finally:
        b.close()
        pw.stop()
