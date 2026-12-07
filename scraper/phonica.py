"""Phonica (London). The site sits behind a bot wall, so pages load in a headless browser."""
import re

from bs4 import BeautifulSoup

from .common import browser, clean, dump_debug, item, log, new_page, smart_case

BASE = "https://www.phonicarecords.com"
AUDIO_CDN = "https://dmpqep8cljqhc.cloudfront.net/"


def parse(page_html, tags=None):
    soup = BeautifulSoup(page_html, "html.parser")
    grid = soup.find(id="archive-grid-view") or soup
    out = []
    for box in grid.select("div.product-place-holder"):
        link = box.select_one("a.archive-product-link[href]")
        if not link:
            continue
        m = re.search(r"/product/[^/]+/(\d+)", link["href"])
        if not m:
            continue  # empty template the site fills in by script
        pid = m.group(1)
        artist_a = box.select_one(".archive-artist")
        title_s = box.select_one(".archive-title")
        label_a = box.select_one(".archive-label")
        cover = box.select_one("img.archive-cover")
        price = box.select_one(".archive-price")
        stock = box.find(id=re.compile(r"^stock-indicator-"))
        message = clean(box.select_one(".product-special-message").get_text(" ")) if box.select_one(".product-special-message") else ""

        tracks = []
        playlist = box.select_one(".archive-playlist")
        if playlist:
            for s in playlist.find_all("span", id=True):
                if s["id"].lower().endswith(".mp3"):
                    tracks.append({"n": clean(s.get_text()), "u": AUDIO_CDN + s["id"]})

        price_txt = clean(price.get_text()) if price else ""
        out.append(item(
            "phonica", pid,
            artist=smart_case(artist_a.get_text()) if artist_a else "",
            title=clean(title_s.get_text()) if title_s else "",
            label=smart_case(label_a.get_text()) if label_a else "",
            url=link["href"] if link["href"].startswith("http") else BASE + link["href"],
            cover=cover.get("src", "") if cover else "",
            price=f"£{price_txt}" if price_txt else "",
            formats=["vinyl"], tags=list(tags or []), tracks=tracks,
            soldout=bool(stock and "circle-shape-red" in " ".join(stock.get("class", []))) or None,
            pre=("pre-order" in message.lower()) or None,
        ))
    return out


def scrape(cfg, state):
    results = {}
    pw, b = browser()
    try:
        page = new_page(b)
        for group, cats in (cfg.get("genres") or {}).items():
            for cat_id, slug in cats:
                url = f"{BASE}/genre/{cat_id}/{slug}/all/latest/desc/0"
                log(f"phonica: {url}")
                try:
                    page.goto(url, timeout=60000, wait_until="domcontentloaded")
                    page.wait_for_selector("#archive-grid-view", timeout=45000)
                    html = page.content()
                except Exception as e:
                    log(f"  failed: {e}")
                    try:
                        dump_debug(f"phonica_{slug}.html", page.content())
                    except Exception:
                        pass
                    continue
                found = parse(html, [group])
                if not found:
                    dump_debug(f"phonica_{slug}.html", html)
                for it in found:
                    if it["id"] in results:
                        results[it["id"]]["tags"] = sorted(set(results[it["id"]]["tags"]) | {group})
                    else:
                        results[it["id"]] = it
    finally:
        b.close()
        pw.stop()
    return list(results.values())
