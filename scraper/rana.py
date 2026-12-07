"""Rana Musica (Shimokitazawa, Tokyo). Release details from the shop's public product list
(Shopify); clips from the new-release pages, where each card carries its mp3 addresses."""
import re

from bs4 import BeautifulSoup

from .common import clean, dump_debug, genre_groups, get, item, log, page_text

BASE = "https://ranamusica.info"


def _https(u):
    u = u.strip()
    return "https:" + u if u.startswith("//") else u


def parse_clips(page_html):
    """handle -> tracks, from the sound-source blocks on a collection page."""
    soup = BeautifulSoup(page_html, "html.parser")
    clips = {}
    for el in soup.select("[data-sound-source]"):
        handle = (el.get("data-artwork-link") or "").rstrip("/").rsplit("/", 1)[-1]
        urls = [_https(u) for u in (el.get("data-sound-source") or "").split(",") if u.strip()]
        names = [clean(n) for n in (el.get("data-track-title") or "").split(",") if n.strip()]
        if handle and urls:
            clips[handle] = [{"n": names[i] if i < len(names) else f"Track {i + 1}", "u": u}
                             for i, u in enumerate(urls) if re.search(r"\.mp3", u)]
    return clips


def parse(products, clips):
    out = []
    for p in products:
        raw = clean(p.get("title"))
        artist, title = ("", raw)
        for sep in (" || ", "||", " - "):
            if sep in raw:
                artist, title = [clean(x) for x in raw.split(sep, 1)]
                break
        tags = p.get("tags") or []
        if isinstance(tags, str):
            tags = [t.strip() for t in tags.split(",")]
        variants = p.get("variants") or []
        price = variants[0].get("price") if variants else ""
        try:
            yen = float(price) if price else 0
            if 0 < yen < 300:
                yen *= 100
            price = f"¥{round(yen):,}" if yen else ""
        except ValueError:
            price = ""
        images = p.get("images") or []
        ptype = clean(p.get("product_type"))
        text = clean(BeautifulSoup(p.get("body_html") or "", "html.parser").get_text(" "))
        handle = p.get("handle")
        out.append(item(
            "rana", p.get("id"),
            artist=artist, title=title, label=clean(p.get("vendor")), url=f"{BASE}/products/{handle}",
            cover=(images[0].get("src") if images else "") or "", blurb=text, price=price,
            formats=["vinyl"], tags=genre_groups(*tags), raw_tags=tags[:5], tracks=clips.get(handle, []),
            pre=("pre-order" in ptype.lower()) or None,
            note="Restock" if "re-stock" in ptype.lower() else None,
            soldout=(not any(v.get("available", True) for v in variants)) if variants else None,
        ))
    return out


def scrape(cfg, state):
    coll = cfg.get("collection", "new-release")
    clips = {}
    for page in range(1, int(cfg.get("pages", 3)) + 1):
        url = f"{BASE}/collections/{coll}?sort_by=created-descending&page={page}"
        log(f"rana: {url}")
        found = parse_clips(page_text(url, referer=BASE + "/"))
        if not found:
            break
        clips.update(found)
    url = f"{BASE}/collections/{coll}/products.json?limit={int(cfg.get('limit', 150))}"
    log(f"rana: {url}")
    products = get(url, referer=BASE + "/").json().get("products", [])
    items = parse(products, clips)
    if items and not any(i["tracks"] for i in items):
        dump_debug("rana_clips.html", "no clips matched any product")
    return items
