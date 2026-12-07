"""Honest Jon's (London). The shop's 'Latest 100 arrivals' list; clips are on each release
page, which is opened once per release and remembered."""
import re

from bs4 import BeautifulSoup

from .common import cached_tracks, clean, dump_debug, find_price, formats_from_text, item, log, page_text

BASE = "https://honestjons.com"


def parse(page_html):
    soup = BeautifulSoup(page_html, "html.parser")
    out = []
    for box in soup.select("div.item"):
        a = box.select_one(".album_title h2 a[href]")
        if not a:
            continue
        url = a["href"] if a["href"].startswith("http") else BASE + a["href"]
        if "/release/" not in url:
            continue
        title = box.select_one(".album_title h3")
        label = box.select_one(".album_title h4")
        img = box.select_one(".cover img")
        cover = (img.get("src") or "") if img else ""
        if cover and not cover.startswith("http"):
            cover = BASE + "/" + cover.lstrip("/")
        blurb = box.select_one(".desc p")
        buttons = [clean(b.get_text(" ")) for b in box.select("ul.formats button")]
        if not buttons:
            continue  # events and other non-record entries have nothing to buy
        out.append(item(
            "honestjons", url.split("/shop/", 1)[-1],
            artist=clean(a.get_text()), title=clean(title.get_text()) if title else "",
            label=clean(label.get_text()) if label else "", url=url, cover=cover,
            blurb=clean(blurb.get_text(" ")) if blurb else "", price=find_price(buttons[0]),
            formats=formats_from_text(" ".join(buttons)) or ["vinyl"], fmt=buttons[0].split("£")[0].strip(),
        ))
    return out


def _clips(url):
    soup = BeautifulSoup(page_text(url, referer=BASE + "/shop/latest_100_arrivals"), "html.parser")
    tracks = [{"n": clean(a.get_text()) or f"Track {i + 1}", "u": a["href"]}
              for i, a in enumerate(soup.select("a.preview_track[href]")) if re.search(r"\.mp3", a["href"])]
    return tracks, {}


def scrape(cfg, state):
    results = {}
    for page in range(1, int(cfg.get("pages", 2)) + 1):
        url = f"{BASE}/shop/latest_100_arrivals" + (f"/{page}" if page > 1 else "")
        log(f"honestjons: {url}")
        html = page_text(url, referer=BASE + "/")
        found = parse(html)
        if not found:
            dump_debug(f"honestjons_{page}.html", html)
            break
        for it in found:
            results.setdefault(it["id"], it)
    budget = [int(cfg.get("clip_lookups_per_run", 40))]
    for it in results.values():
        it["tracks"], _ = cached_tracks(state, "honestjons_audio", it["id"], budget, lambda u=it["url"]: _clips(u))
    return list(results.values())
