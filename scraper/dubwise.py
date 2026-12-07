"""Dubwise Vinyl (Shopify). Latest arrivals come from the shop's public products.json;
listening is through the YouTube videos the shop embeds on each product."""
import re

from bs4 import BeautifulSoup

from .common import clean, get, item, log

BASE = "https://dubwisevinyl.com"
YT_RE = re.compile(r"(?:youtube(?:-nocookie)?\.com/(?:embed/|watch\?v=)|youtu\.be/)([A-Za-z0-9_-]{11})")
FMT_RE = re.compile(r'\s*((?:\d+x)?(?:LP|EP|CD)|\d{1,2}"|\d{1,2}\'\'|\d{1,2}\s?inch)\s*$', re.I)


def parse(products):
    out = []
    for p in products:
        raw_title = clean(p.get("title"))
        artist, title = "", raw_title
        if "|" in raw_title:
            artist, title = [clean(x) for x in raw_title.split("|", 1)]
        elif " - " in raw_title:
            artist, title = [clean(x) for x in raw_title.split(" - ", 1)]
        fmt = ""
        m = FMT_RE.search(title)
        if m:
            fmt = m.group(1)
            title = title[: m.start()].strip()
        body = p.get("body_html") or ""
        text = clean(BeautifulSoup(body, "html.parser").get_text(" "))
        label = ""
        lm = re.search(r"\bLabel\s*[:\-]\s*([^\n|•]+?)(?:\s{2,}|\s+Cat|\.|$)", text)
        if lm:
            label = clean(lm.group(1))[:60]
        cat = ""
        cm = re.search(r"\bCat(?:alogue)?\.?\s*(?:No\.?|#)?\s*[:\-]\s*([A-Z0-9][A-Z0-9 .\-]{1,20})", text)
        if cm:
            cat = clean(cm.group(1))
        yt = list(dict.fromkeys(YT_RE.findall(body)))
        variants = p.get("variants") or []
        price = variants[0].get("price") if variants else ""
        images = p.get("images") or []
        tags = p.get("tags") or []
        if isinstance(tags, str):
            tags = [t.strip() for t in tags.split(",")]
        vendor = clean(p.get("vendor"))
        if not label and vendor.lower() not in ("dubwise vinyl", "dubwise", ""):
            label = vendor
        out.append(item(
            "dubwise", p.get("id"),
            artist=artist, title=title, label=label,
            cat=cat, url=f"{BASE}/products/{p.get('handle')}",
            cover=(images[0].get("src") if images else "") or "", blurb=text, price=f"£{price}" if price else "",
            formats=["vinyl"], fmt=fmt, tags=["dub"], raw_tags=tags,
            embed={"t": "yt", "ids": yt[:4]} if yt else None,
            soldout=(not any(v.get("available", True) for v in variants)) if variants else None,
        ))
    return out


def scrape(cfg, state):
    coll = cfg.get("collection", "latest-arrivals")
    url = f"{BASE}/collections/{coll}/products.json?limit={int(cfg.get('limit', 60))}"
    log(f"dubwise: {url}")
    data = get(url, referer=BASE + "/").json()
    return parse(data.get("products", []))
