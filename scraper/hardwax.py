"""Hard Wax (Berlin). Listing pages carry clips, label, cat and the shop's one-line blurb."""
import re

from bs4 import BeautifulSoup

from .common import clean, dump_debug, find_price, formats_from_text, get, item, log

BASE = "https://hardwax.com"


def parse(page_html, tags=None):
    soup = BeautifulSoup(page_html, "html.parser")
    out = []
    for box in soup.find_all(id=re.compile(r"^record-\d+$")):
        rid = box["id"].split("-", 1)[1]
        link = box.find("a", href=re.compile(rf"^/{rid}/"))
        url = BASE + link["href"] if link else f"{BASE}/{rid}/"

        heading = box.find(["h2", "h3"])
        head_text = clean(heading.get_text(" ")) if heading else ""
        artist, title = "", head_text
        if ": " in head_text:
            artist, title = head_text.split(": ", 1)
        if not artist:
            act = box.find("a", href=re.compile(r"^/act/"))
            if act:
                artist = clean(act.get("title") or act.get_text()).rstrip(":")

        label_a = box.find("a", href=re.compile(r"^/label/"))
        label = clean(label_a.get("title") or label_a.get_text()) if label_a else ""
        cat = ""
        if label_a:
            for a in label_a.parent.find_all("a", href=re.compile(rf"^/{rid}/")):
                if clean(a.get_text()):
                    cat = clean(a.get_text())
                    break

        covers = [img.get("src", "") for img in box.find_all("img")]
        covers = [c for c in covers if "media.hardwax.com/images/" in c]
        cover = covers[0] if covers else f"https://media.hardwax.com/images/{rid}a.jpg"
        cover_big = cover.replace(".jpg", "big.jpg") if not cover.endswith("big.jpg") else cover

        blurb_p = box.find("p")
        blurb = clean(blurb_p.get_text(" ")) if blurb_p else ""

        # "Add to order" buttons name each format with its price: 12" € 16.5, 5 MP3s € 6.25 ...
        adds = [clean(a.get_text(" ")) + " " + clean(a.get("title", "")) for a in box.find_all("a", href=re.compile(r"^#add/"))]
        add_text = " | ".join(adds)
        formats = formats_from_text(add_text) or ["vinyl"]
        price = find_price(adds[0]) if adds else ""

        tracks = []
        for a in box.find_all("a", href=re.compile(r"\.mp3(\?|$)")):
            name = clean(a.get("title") or a.get_text(" "))
            if artist and name.startswith(artist + ": "):
                name = name[len(artist) + 2:]
            tracks.append({"n": name, "u": a["href"]})

        text = clean(box.get_text(" ")).lower()
        out.append(item(
            "hardwax", rid,
            artist=artist, title=title, label=label, cat=cat, url=url,
            cover=cover_big, cover_small=cover, blurb=blurb, price=price, formats=formats,
            tags=list(tags or []), tracks=tracks,
            soldout=("sold out" in text or "out of stock" in text) or None,
        ))
    return out


def scrape(cfg, state):
    results = {}
    targets = [(p, []) for p in cfg.get("pages", [])]
    for group, sections in (cfg.get("sections") or {}).items():
        targets += [(s, [group]) for s in sections]
    for path, tags in targets:
        url = f"{BASE}/{path}/"
        log(f"hardwax: {url}")
        try:
            page = get(url, referer=BASE + "/").text
        except Exception as e:  # keep going with the other pages
            log(f"  failed: {e}")
            continue
        found = parse(page, tags)
        if not found:
            dump_debug(f"hardwax_{path}.html", page)
        for it in found:
            if it["id"] in results:
                results[it["id"]]["tags"] = sorted(set(results[it["id"]]["tags"]) | set(tags))
            else:
                results[it["id"]] = it
    return list(results.values())
