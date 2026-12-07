"""Decks.de (Germany). New-release lists per section; the shop's own audio service gives the
clip addresses for each release, looked up once and remembered."""
import html as htmllib
import re

from bs4 import BeautifulSoup

from .common import cached_tracks, clean, dump_debug, genre_groups, get, item, log, page_text, smart_case

BASE = "https://www.decks.de"
LIST = BASE + "/decks/workfloor/lists/list_db.php?now_Was=news&wo={section}&aktuell={page}"


def _blocks(page_html):
    """Each release starts at its findTrack link; cut the page there."""
    starts = [m.start() for m in re.finditer(r"findTrack\.php\?code=", page_html)]
    for i, start in enumerate(starts):
        end = starts[i + 1] if i + 1 < len(starts) else len(page_html)
        block = page_html[start:end]
        if 'class="LArtist' in block or 'class="LTitel' in block:
            yield block


def _cover(code):
    return f"https://gfx67.decks.de/decks/gfx/co_large/front/end_{code[-1]}/{code}.jpg" if code else ""


def parse(page_html, tags=None):
    out, seen = [], set()
    for block in _blocks(page_html):
        m = re.match(r"findTrack\.php\?code=([^\"'&]+)", block)
        code = m.group(1) if m else ""
        if not code or code in seen:
            continue
        seen.add(code)
        soup = BeautifulSoup('<div x="' + block, "html.parser")
        get_text = lambda sel: clean(soup.select_one(sel).get_text(" ")) if soup.select_one(sel) else ""
        link = soup.find("a", href=re.compile(r"https://www\.decks\.de/track/"))
        price = soup.select_one(".preisschild")
        price_txt = ""
        if price:
            num = re.search(r"\d+[.,]\d{2}", price.get_text())
            price_txt = f"€{num.group(0).replace(',', '.')}" if num else ""
        styles = [clean(s.get_text()) for s in soup.select(".LStyle")]
        fmt = re.sub(r"\s*\d{1,2}\.\d{1,2}\.\d{2,4}\s*$", "", get_text(".LFormat"))
        names = [clean(t.get_text(" ")) for t in soup.select(".SoundList .OneListen a")]
        text = clean(soup.get_text(" ")).lower()
        out.append(item(
            "decks", code,
            artist=smart_case(get_text(".LArtist")), title=smart_case(get_text(".LTitel")), label=smart_case(get_text(".LLabel")),
            cat=get_text(".LLabelcat"), url=link["href"] if link else f"{BASE}/decks/workfloor/lists/findTrack.php?code={code}",
            cover=_cover(code), price=price_txt, formats=["vinyl"], fmt=fmt,
            tags=sorted(set(list(tags or []) + genre_groups(*styles))), raw_tags=list(dict.fromkeys(styles))[:5],
            track_names=names, soldout=("ausverkauft" in text or "sold out" in text) or None,
        ))
    return out


def _audio(code):
    r = get(f"{BASE}/decks/rpc/getAudio.php?id={code}", referer=BASE + "/", tries=1,
            headers={"Accept": "application/json"})
    data = r.json() or {}
    urls = data.get("sound") or []
    names = data.get("track") or []
    tracks = [{"n": clean(htmllib.unescape(names[i])) if i < len(names) else f"Track {i + 1}", "u": u}
              for i, u in enumerate(urls) if isinstance(u, str) and u.startswith("http")]
    cover = data.get("gfxbigger_ssl") or data.get("gfx_ssl") or ""
    return tracks, {"cover": cover} if isinstance(cover, str) and cover.startswith("https://") else {}


def scrape(cfg, state):
    results = {}
    for group, sections in (cfg.get("sections") or {}).items():
        for section in sections:
            for page in range(1, int(cfg.get("pages", 1)) + 1):
                url = LIST.format(section=section, page=page)
                log(f"decks: {url}")
                html = page_text(url, referer=BASE + "/")
                found = parse(html, [group])
                if not found:
                    dump_debug(f"decks_{section}.html", html)
                    break
                for it in found:
                    if it["id"] in results:
                        results[it["id"]]["tags"] = sorted(set(results[it["id"]]["tags"]) | {group})
                    else:
                        results[it["id"]] = it
    budget = [int(cfg.get("clip_lookups_per_run", 60))]
    for it in results.values():
        code = it["id"].split(":", 1)[1]
        tracks, extra = cached_tracks(state, "decks_audio", it["id"], budget, lambda c=code: _audio(c))
        it["tracks"] = tracks
        if extra.get("cover"):
            it["cover"] = extra["cover"]
        it.pop("track_names", None)
    return list(results.values())
