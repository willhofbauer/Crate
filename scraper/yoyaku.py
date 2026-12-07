"""Yoyaku (Paris / Tokyo). Style listings, newest first; clips come from the shop's own
preview service, looked up once per release and remembered."""
import re

from bs4 import BeautifulSoup

from .common import USER_AGENTS, cached_tracks, clean, dump_debug, genre_groups, item, log, page_text, session, smart_case

BASE = "https://yoyaku.io"


def parse(page_html, tags=None):
    soup = BeautifulSoup(page_html, "html.parser")
    out = []
    for li in soup.select("li.product"):
        play = li.select_one("[data-product]")
        title_a = li.select_one(".woocommerce-loop-product__title a") or li.select_one("h2 a")
        if not play or not title_a:
            continue
        pid = play["data-product"]
        artists = [smart_case(a.get_text()) for a in li.select(".product-artists a")]
        label = li.select_one(".product-label-name")
        sku = li.select_one(".product-sku")
        feats = li.select_one(".product-features")
        styles = [clean(a.get_text()) for a in feats.select("a")] if feats else []
        fmt = ""
        if feats:
            tail = clean(feats.get_text(" ")).split("|")[-1].strip()
            fmt = tail if tail not in styles else ""
        img = li.select_one("img")
        price = li.select_one(".price")
        price_txt = ""
        if price:
            num = re.search(r"\d+[.,]\d{2}", price.get_text())
            price_txt = f"€{num.group(0).replace(',', '.')}" if num else ""
        out.append(item(
            "yoyaku", pid,
            artist=" & ".join(artists) or "Various", title=clean(title_a.get_text()),
            label=clean(label.get_text()) if label else "", cat=clean(sku.get_text()) if sku else "",
            url=title_a["href"], cover=(img.get("src") or "") if img else "", price=price_txt,
            formats=["vinyl"], fmt=fmt, tags=sorted(set(list(tags or []) + genre_groups(*styles))), raw_tags=styles[:5],
            soldout=("outofstock" in li.get("class", [])) or None,
        ))
    return out


def _audio(pid):
    r = session.post(f"{BASE}/wp-json/yoyaku/v1/track", data={"id": pid}, timeout=20,
                     headers={"Accept": "application/json", "Origin": BASE, "Referer": BASE + "/", "User-Agent": USER_AGENTS[0]})
    if r.status_code in (401, 403, 429):
        return [], {}
    payload = r.json() if r.ok else {}
    if not payload.get("success"):
        return [], {}
    tracks = [{"n": clean(t.get("title")) or f"Track {i + 1}", "u": t.get("mp3")}
              for i, t in enumerate(payload.get("data") or []) if str(t.get("mp3", "")).startswith("http")]
    return tracks, {}


def scrape(cfg, state):
    results = {}
    for group, styles in (cfg.get("styles") or {}).items():
        for style in styles:
            url = f"{BASE}/style/{style}/?orderby=date"
            log(f"yoyaku: {url}")
            html = page_text(url, referer=BASE + "/")
            found = parse(html, [group])
            if not found:
                dump_debug(f"yoyaku_{style}.html", html)
            for it in found:
                if it["id"] in results:
                    results[it["id"]]["tags"] = sorted(set(results[it["id"]]["tags"]) | {group})
                else:
                    results[it["id"]] = it
    budget = [int(cfg.get("clip_lookups_per_run", 60))]
    for it in results.values():
        pid = it["id"].split(":", 1)[1]
        it["tracks"], _ = cached_tracks(state, "yoyaku_audio", it["id"], budget, lambda p=pid: _audio(p))
    return list(results.values())
