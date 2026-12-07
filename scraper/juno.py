"""Juno Records. New-this-week listings per genre, with mp3 clips for every track."""
import re

from bs4 import BeautifulSoup

from .common import clean, dump_debug, find_price, get, item, log, smart_case

BASE = "https://www.juno.co.uk"


def _cover(img):
    if not img:
        return ""
    src = img.get("src", "")
    if not src or src.startswith("data:"):
        src = img.get("data-src", "")
    if "/150/" in src and src.endswith(".jpg"):
        src = src.replace("/150/", "/300/").replace(".jpg", "-MED.jpg").replace("-MED-MED", "-MED")
    return src


def parse(page_html, tags=None):
    soup = BeautifulSoup(page_html, "html.parser")
    out = []
    for box in soup.find_all("div", id=re.compile(r"^item-\d+-\d+$")):
        sid = box["id"][len("item-"):]
        prod_links = box.find_all("a", href=re.compile(r"^(https://www\.juno\.co\.uk)?/products/"))
        if not prod_links:
            continue
        url = prod_links[0]["href"]
        url = url if url.startswith("http") else BASE + url

        title, fmt = "", ""
        for a in prod_links:
            if clean(a.get_text()):
                title = clean(a.get_text())
                fmt_span = a.find_next_sibling("span")
                fmt = clean(fmt_span.get_text()) if fmt_span else ""
                break

        artist_a = box.find_all("a", href=re.compile(r"^/artists/"))
        if artist_a:
            artist = " & ".join(dict.fromkeys(smart_case(a.get_text()) for a in artist_a if clean(a.get_text())))
        elif box.find("strong", string=re.compile(r"^\s*VARIOUS\s*$")):
            artist = "Various"
        else:
            artist = ""
        label_a = box.find("a", href=re.compile(r"^/labels/"))
        label = clean(label_a.get_text()) if label_a else ""

        text = clean(box.get_text(" "))
        m = re.search(r"Cat:\s*(.+?)\.\s*Rel:\s*([0-9]{1,2} [A-Za-z]{3} [0-9]{2})", text)
        cat, rel = (m.group(1).strip(), m.group(2)) if m else ("", "")

        tracks = []
        for t in box.select(".listing-track"):
            a = t.find("a", href=re.compile(r"\.mp3(\?|$)"))
            name = clean(t.get_text(" "))
            if a:
                tracks.append({"n": name, "u": a["href"]})

        review = ""
        notes = box.select_one(".dvi-sales-notes")
        if notes:
            review = clean(notes.get_text(" ")).replace("Review:", "").replace("… Read more", "").strip()

        tag_spans = [clean(s.get_text()) for s in box.select(".juno-tags-tag")]
        low = text.lower()
        out.append(item(
            "juno", sid,
            artist=artist, title=title, label=label, cat=cat, url=url, cover=_cover(box.find("img")),
            blurb=review, price=find_price(text), formats=["vinyl"], fmt=fmt.strip("()"), rel=rel,
            tags=list(tags or []), raw_tags=tag_spans, tracks=tracks,
            soldout=("out of stock" in low) or None, pre=("pre-order" in low or "preorder" in low) or None,
        ))
    return out


def scrape(cfg, state):
    results = {}
    pages = int(cfg.get("pages_per_genre", 1))
    for group, slugs in (cfg.get("genres") or {}).items():
        for slug in slugs:
            for p in range(1, pages + 1):
                url = f"{BASE}/{slug}/this-week/" + (f"{p}/" if p > 1 else "")
                log(f"juno: {url}")
                try:
                    page = get(url, referer=BASE + "/").text
                except Exception as e:
                    log(f"  failed: {e}")
                    if "403" in str(e):
                        raise RuntimeError("This shop turns away automatic requests, so it was skipped")
                    break
                found = parse(page, [group])
                if not found:
                    if p == 1:
                        dump_debug(f"juno_{slug}.html", page)
                    break
                for it in found:
                    if it["id"] in results:
                        results[it["id"]]["tags"] = sorted(set(results[it["id"]]["tags"]) | {group})
                    else:
                        results[it["id"]] = it
    return list(results.values())
