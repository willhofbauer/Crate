"""Meditations (Kyoto). New arrivals from the shop's public product list (Shopify); listening is
through the YouTube or Bandcamp players the shop puts on each product."""
import re

from bs4 import BeautifulSoup

from .common import clean, genre_groups, get, item, log

BASE = "https://meditations.jp"
YT_RE = re.compile(r"(?:youtube(?:-nocookie)?\.com/(?:embed/|watch\?v=)|youtu\.be/)([A-Za-z0-9_-]{11})")
BC_ALBUM = re.compile(r"bandcamp\.com/EmbeddedPlayer/(?:[^\"' ]*/)?album=(\d+)")
BC_TRACK = re.compile(r"bandcamp\.com/EmbeddedPlayer/(?:[^\"' ]*/)?track=(\d+)")
FMT_TAIL = re.compile(r"\s*\(([^()]*(?:LP|EP|CD|7|10|12|inch|Cassette|Tape)[^()]*)\)\s*$", re.I)
SKIP_TYPES = {"book", "books", "t-shirt", "tshirt", "merchandise", "goods", "magazine", "dvd", "blu-ray"}


def parse(products):
    out = []
    for p in products:
        ptype = clean(p.get("product_type")).lower()
        tags = p.get("tags") or []
        if isinstance(tags, str):
            tags = [t.strip() for t in tags.split(",")]
        if ptype in SKIP_TYPES or "merchandise" in [t.lower() for t in tags]:
            continue
        raw = clean(p.get("title"))
        fmt = ""
        m = FMT_TAIL.search(raw)
        if m:
            fmt = m.group(1)
            raw = raw[: m.start()].strip()
        artist, title = ("", raw)
        if " - " in raw:
            artist, title = [clean(x) for x in raw.split(" - ", 1)]
        body = p.get("body_html") or ""
        yt = list(dict.fromkeys(YT_RE.findall(body)))
        embed = None
        album, track = BC_ALBUM.search(body), BC_TRACK.search(body)
        if album or track:
            embed = {"t": "bc"}
            if album:
                embed["album"] = int(album.group(1))
            if track:
                embed["track"] = int(track.group(1))
        elif yt:
            embed = {"t": "yt", "ids": yt[:4]}
        variants = p.get("variants") or []
        price = variants[0].get("price") if variants else ""
        try:
            yen = float(price) if price else 0
            if 0 < yen < 300:      # the shop's list gives yen in hundredths
                yen *= 100
            price = f"¥{round(yen):,}" if yen else ""
        except ValueError:
            price = ""
        genres = [t for t in tags if "/" in t or t.lower() in ("electronic", "ambient", "jazz", "dub", "reggae", "house", "techno")]
        images = p.get("images") or []
        text = clean(BeautifulSoup(body, "html.parser").get_text(" "))
        out.append(item(
            "meditations", p.get("id"),
            artist=artist, title=title, label=clean(p.get("vendor")), url=f"{BASE}/en/products/{p.get('handle')}",
            cover=(images[0].get("src") if images else "") or "", blurb=text, price=price,
            formats=["vinyl"] if re.search(r"LP|EP|7|10|12|inch", fmt or ptype, re.I) else ["vinyl"], fmt=fmt or p.get("product_type"),
            tags=genre_groups(*[g.replace("Minimal", "") if "Ambient" in g else g for g in genres]), raw_tags=genres[:5], embed=embed,
            soldout=(not any(v.get("available", True) for v in variants)) if variants else None,
        ))
    return out


def scrape(cfg, state):
    url = f"{BASE}/en/collections/{cfg.get('collection', 'new-arrivals-1')}/products.json?limit={int(cfg.get('limit', 100))}"
    log(f"meditations: {url}")
    data = get(url, referer=BASE + "/en").json()
    return parse(data.get("products", []))
