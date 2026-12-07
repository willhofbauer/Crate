"""DNR Vinyl (UK garage, grime, house, dubstep). The "New Releases (In Stock)" pages list the
newest stock, each with a preview clip. Titles are written "Title – Artist"."""
import base64
import json
import re

from bs4 import BeautifulSoup

from .common import clean, dump_debug, find_price, genre_groups, item, log, page_text

BASE = "https://dnrvinyl.co.uk"
LISTING = "/product-category/new-releases-main/"
SPLIT = re.compile(r"\s+[–—-]\s+")


def split_name(name):
    parts = SPLIT.split(clean(name))
    if len(parts) < 2:
        return "", parts[0]
    return parts[-1], " – ".join(parts[:-1])


def biggest(img):
    if not img:
        return ""
    best, width = img.get("src") or "", 0
    for part in (img.get("srcset") or "").split(","):
        bits = part.strip().split()
        if len(bits) == 2 and bits[1].endswith("w") and bits[1][:-1].isdigit() and int(bits[1][:-1]) > width:
            best, width = bits[0], int(bits[1][:-1])
    return best if best.startswith("https://") else ""


def clips(box):
    out = []
    app = box.select_one("[data-tracks]")
    if app:
        raw = app["data-tracks"]
        try:
            for t in json.loads(base64.b64decode(raw + "=" * (-len(raw) % 4))):
                if str(t.get("url", "")).startswith("https://"):
                    out.append(t["url"])
        except ValueError:
            pass
    if not out:
        out = [s["src"] for s in box.select("audio source[src]") if s["src"].startswith("https://")]
    seen = list(dict.fromkeys(out))
    return [{"n": "Preview" if len(seen) == 1 else f"Preview {i + 1}", "u": u} for i, u in enumerate(seen)]


def parse(page_html):
    soup = BeautifulSoup(page_html, "html.parser")
    out = []
    for box in soup.select("div.product-small.col.product"):
        classes = box.get("class", [])
        pid = next((c[5:] for c in classes if re.fullmatch(r"post-\d+", c)), None)
        link = box.select_one(".woocommerce-loop-product__title a[href]") or box.select_one("a.woocommerce-LoopProduct-link[href]")
        if not pid or not link:
            continue
        artist, title = split_name(link.get_text(" "))
        words = [c.split("-", 1)[1].replace("-", " ") for c in classes if c.startswith(("product_cat-", "product_tag-"))]
        words = [w for w in words if not w.isdigit() and w not in ("new release", "new releases main")]
        badge = clean(" ".join(b.get_text(" ") for b in box.select(".badge-inner")))
        price_el = box.select_one(".price ins") or box.select_one(".price")
        out.append(item(
            "dnr", pid,
            artist=artist, title=title, url=link["href"], cover=biggest(box.select_one(".box-image img")),
            price=find_price(price_el.get_text(" ")) if price_el else "",
            formats=["vinyl"], tags=genre_groups(*words), raw_tags=list(dict.fromkeys(words)), tracks=clips(box),
            soldout=("outofstock" in classes) or None,
            pre=bool(re.search(r"pre-?order|pre-?sale", badge, re.I)) or None,
            note="Back in stock" if re.search(r"back in stock", badge, re.I) else "",
        ))
    return out


def scrape(cfg, state):
    results = {}
    for n in range(1, int(cfg.get("pages", 3)) + 1):
        url = BASE + LISTING + (f"page/{n}/" if n > 1 else "")
        log(f"dnr: {url}")
        page = page_text(url, referer=BASE + "/")
        found = parse(page)
        if not found:
            dump_debug(f"dnr-{n}.html", page)
            break
        for it in found:
            results.setdefault(it["id"], it)
    return list(results.values())
