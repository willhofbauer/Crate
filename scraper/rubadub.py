"""Rubadub (Glasgow). Release details from the shop's public product list (Shopify), using its
"Selected New Arrivals" records collection; artist, label, genre and format come from the
product's tags ("Artist|…", "Label|…"). Clips are the mp3 addresses on each record's own page,
named after their side (A1, B1…), looked up once per record."""
import html as htmllib
import re
import urllib.parse

from bs4 import BeautifulSoup

from .common import cached_tracks, clean, genre_groups, get, item, log, page_text

BASE = "https://rubadub.co.uk"
AUDIO_RE = re.compile(r"""https?:(?:\\?/){2}[^"'\s<>()]+?\.(?:mp3|m4a|ogg)(?:\?[^"'\s<>()]*)?""", re.I)
SIDE_RE = re.compile(r"(?:^|[_\-\s.])([A-H]\d{1,2}|AA\d?)(?=$|[_\-\s.])", re.I)
NOISE_RE = re.compile(r"^(?:clips?|snip+ets?|snippets?|samples?|previews?|excerpts?)\b[\s_\-]*\d*[\s_\-]*", re.I)


def _tagmap(tags):
    out = {}
    for t in tags:
        if "|" in t:
            k, v = t.split("|", 1)
            out.setdefault(k.strip().lower(), []).append(clean(v))
    return out


def track_name(url, i):
    """A1, B2… when the file name carries the side, else a tidied file name."""
    stem = urllib.parse.unquote(url.split("?")[0].rsplit("/", 1)[-1]).rsplit(".", 1)[0]
    m = SIDE_RE.search(stem)
    if m:
        return m.group(1).upper()
    nice = clean(NOISE_RE.sub("", re.sub(r"[_\-]+", " ", stem)))
    return nice[:60] if nice and not re.fullmatch(r"[0-9a-f ]{12,}|\d+", nice, re.I) else f"Track {i + 1}"


def parse_clips(page_html):
    urls = []
    for u in AUDIO_RE.findall(htmllib.unescape(page_html or "")):
        u = u.replace("\\/", "/")
        if u not in urls:
            urls.append(u)
    return [{"n": track_name(u, i), "u": u} for i, u in enumerate(urls[:12])]


def _clips(url):
    return parse_clips(page_text(url, referer=BASE + "/collections/records-new-arrivals")), {}


def parse(products):
    out = []
    for p in products:
        if clean(p.get("product_type")).lower() not in ("records", "record", "vinyl", ""):
            continue
        tags = p.get("tags") or []
        if isinstance(tags, str):
            tags = [t.strip() for t in tags.split(",")]
        tm = _tagmap(tags)
        title = clean(p.get("title"))
        artist = ", ".join(tm.get("artist", [])[:3])
        if not artist and " - " in title:
            artist, title = [clean(x) for x in title.split(" - ", 1)]
        label = (tm.get("label") or [clean(p.get("vendor"))])[0]
        fmts = " ".join(tm.get("format", [])).lower()
        formats = ["digital"] if fmts and not re.search(r"vinyl|lp|12|10|7|cassette|tape|cd", fmts) else ["vinyl"]
        variants = p.get("variants") or []
        price = variants[0].get("price") if variants else ""
        images = p.get("images") or []
        text = clean(BeautifulSoup(p.get("body_html") or "", "html.parser").get_text(" "))
        genres = tm.get("genre", [])
        handle = p.get("handle")
        out.append(item(
            "rubadub", p.get("id"),
            artist=artist, title=title, label=label, url=f"{BASE}/products/{handle}",
            cover=(images[0].get("src") if images else "") or "", blurb=text, price=f"£{price}" if price else "",
            formats=formats, tags=genre_groups(*genres), raw_tags=genres[:3],
            pre=any(re.search(r"pre-?order", t, re.I) for t in tags) or None,
            soldout=(not any(v.get("available", True) for v in variants)) if variants else None,
        ))
    return out


def scrape(cfg, state):
    coll = cfg.get("collection", "records-new-arrivals")
    url = f"{BASE}/collections/{coll}/products.json?limit={int(cfg.get('limit', 100))}"
    log(f"rubadub: {url}")
    items = parse(get(url, referer=BASE + "/pages/record-store").json().get("products", []))
    budget = [int(cfg.get("clip_lookups_per_run", 60))]
    for it in items:
        it["tracks"], _ = cached_tracks(state, "rubadub_audio", it["id"], budget, lambda u=it["url"]: _clips(u))
    return items
