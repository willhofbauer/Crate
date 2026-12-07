"""Idle Hands (Bristol). The home page lists the newest stock, each with its clips."""
import re

from bs4 import BeautifulSoup

from .common import clean, dump_debug, find_price, genre_groups, item, log, page_text

BASE = "https://idlehandsbristol.com"


def parse(page_html):
    soup = BeautifulSoup(page_html, "html.parser")
    out = []
    for li in soup.select("li.product"):
        classes = li.get("class", [])
        pid = next((c[5:] for c in classes if re.fullmatch(r"post-\d+", c)), None)
        link = li.select_one("a.woocommerce-LoopProduct-link[href]")
        if not pid or not link:
            continue
        title = li.select_one(".woocommerce-loop-product__title")
        artist = li.select_one(".woocommerce-loop-product__artist")
        img = li.select_one("img")
        cover = ""
        if img:
            cover = img.get("data-lazy-src") or img.get("src") or ""
            if cover.startswith("data:"):
                cover = ""
        cats = [c[len("product_cat-"):].replace("-", " ") for c in classes if c.startswith("product_cat-")]
        tracks = []
        for a in li.select("li.has-track a[data-track]"):
            name = clean(a.get("data-name") or a.get_text())
            tracks.append({"n": name, "u": a["data-track"]})
        price = li.select_one(".price")
        out.append(item(
            "idlehands", pid,
            artist=clean(artist.get_text()) if artist else "",
            title=clean(title.get_text()) if title else clean(img.get("alt")) if img else "",
            url=link["href"], cover=cover, price=find_price(price.get_text(" ")) if price else "",
            formats=["vinyl"], tags=genre_groups(*cats), raw_tags=cats, tracks=tracks,
            soldout=("outofstock" in classes) or None,
        ))
    return out


def scrape(cfg, state):
    results = {}
    for path in cfg.get("pages", ["/"]):
        url = BASE + path
        log(f"idlehands: {url}")
        page = page_text(url, referer=BASE + "/")
        found = parse(page)
        if not found:
            dump_debug("idlehands.html", page)
        for it in found:
            results.setdefault(it["id"], it)
    return list(results.values())
