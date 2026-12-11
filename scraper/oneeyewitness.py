"""One Eye Witness (Amsterdam), a Common Ground shop. Reads the shop's "New Releases" list (and its
exclusive pre-orders), which is newest first by itself. Each tile gives artist, title, label,
catalogue number, price and stock; the page's own data block carries each record's tracklist, and
every track with a snippet plays from /_audio/<record>/<side>, which sends the phone on to a fresh
clip address each time. Styles (House, Techno…) are only on each record's own page, which is
opened once per record and remembered; it also fills in tracks the list didn't carry.

robots.txt asks robots to stay off addresses that start with ?sort= and similar filters, so only
the plain list addresses (and ?page=N) are read."""
import json
import re
import urllib.parse

from bs4 import BeautifulSoup

from .common import cached_tracks, clean, dump_debug, find_price, genre_groups, item, log, page_text

BASE = "https://www.one-eye-witness.com"
NEW = "/collection/4/new-releases-in-stock"
PRE = "/collection/1/exclusive-pre-orders-new-listed-latest"
PUSH = re.compile(r"self\.__next_f\.push\((\[.*?\])\)</script>", re.S)
ITEM_START = re.compile(r'\{"_id":"[0-9a-f]{24}","id":"(\d+)","path":"/release/')
LABEL_CAT = re.compile(r"^(.*?)\s*\(+([^()]*)\)+\s*$")
PHYSICAL = re.compile(r"vinyl|cd|cassette|tape|lp|box", re.I)


def page_data(page_html):
    """The page's streamed data block (Next.js), joined back into one text."""
    out = []
    for raw in PUSH.findall(page_html or ""):
        try:
            v = json.loads(raw)
        except ValueError:
            continue
        if isinstance(v, list) and len(v) > 1 and v[0] == 1 and isinstance(v[1], str):
            out.append(v[1])
    return "".join(out)


def items_in(data):
    """Every record object in the data block, by record id."""
    found, dec = {}, json.JSONDecoder()
    for m in ITEM_START.finditer(data):
        try:
            obj, _ = dec.raw_decode(data, m.start())
        except ValueError:
            continue
        found.setdefault(m.group(1), obj)
    return found


def tracks_from(rid, tracklist):
    """Tracks with a snippet. None when the list is incomplete, so the record's page is read instead."""
    if not isinstance(tracklist, list) or not tracklist:
        return None
    out = []
    for t in tracklist:
        if not isinstance(t, dict):
            return None          # a shortened reference: read the record's own page
        pos = clean(t.get("position"))
        if not pos or not t.get("hasSnippet"):
            continue
        out.append({"n": clean(f"{pos} {t.get('title') or ''}"), "u": f"{BASE}/_audio/{rid}/{urllib.parse.quote(pos)}"})
    return out


def label_and_cat(alt):
    """'Artist - Title | Label (CAT)' -> ('Label', 'CAT')."""
    if "|" not in (alt or ""):
        return "", ""
    tail = clean(alt.rsplit("|", 1)[1])
    m = LABEL_CAT.match(tail)
    return (clean(m.group(1)), clean(m.group(2))) if m else (tail, "")


def parse(page_html, pre=False):
    soup = BeautifulSoup(page_html, "html.parser")
    data = items_in(page_data(page_html))
    out = []
    for tile in soup.select('div[data-testid="item-tile"]'):
        if tile.get("data-item-type") != "releaseItem":
            continue             # merch, slipmats and so on
        link = tile.select_one('p.title a[href*="/release/"]') or tile.select_one('a[href*="/release/"]')
        m = re.search(r"/release/(\d+)", link["href"]) if link else None
        if not m:
            continue
        rid = m.group(1)
        classes = tile.get("class", [])
        img = tile.select_one("img")
        alt = clean(img.get("alt")) if img else ""
        label, cat = label_and_cat(alt)
        artists = tile.select_one("p.artists")
        artist = clean(artists.get_text(" ")).replace(" ,", ",") if artists else ""
        title = clean(link.get_text(" "))
        if (not artist or not title) and " - " in alt:
            a, t = alt.split("|", 1)[0].split(" - ", 1)
            artist, title = artist or clean(a), title or clean(t)
        kind = clean(tile.get("data-format"))
        size = clean(tile.get("data-format-descriptions"))
        price_el = tile.select_one("span.price")
        cover = (img.get("src") or "") if img else ""
        obj = data.get(rid) or {}
        tracks = tracks_from(rid, (obj.get("data") or {}).get("tracklist"))
        it = item(
            "oneeyewitness", rid,
            artist=artist, title=title, label=label, cat=cat, url=urllib.parse.urljoin(BASE, link["href"]),
            cover=cover if cover.startswith("https://") else "",
            price=find_price(price_el.get_text(" ")) if price_el else "",
            formats=["vinyl"] if not kind or PHYSICAL.search(kind) else ["digital"], fmt=size or kind,
            tracks=tracks or [],
            soldout=("soldOut" in classes) or bool(tile.select_one(".soldOut")) or None,
            pre=pre or ("preorder" in classes) or None,
        )
        it["_complete"] = tracks is not None
        out.append(it)
    return out


def parse_release(page_html, rid):
    """A record's own page: its styles and genres, release date, any description and its tracks."""
    soup = BeautifulSoup(page_html, "html.parser")
    specs = soup.select_one("div.specs") or soup
    styles, genres = [], []
    for a in specs.select('a[href*="?styles="], a[href*="?genres="]'):
        q = urllib.parse.parse_qs(urllib.parse.urlsplit(a["href"]).query)
        for key, bucket in (("styles", styles), ("genres", genres)):
            for v in q.get(key, []):
                v = clean(v)
                if v and v not in bucket:
                    bucket.append(v)
    date = ""
    for p in specs.select("p"):
        m = re.search(r"Release date:\s*(.+)", clean(p.get_text(" ")))
        if m:
            date = m.group(1)
    desc = soup.select_one("div.description")
    tracks = []
    for row in soup.select('[data-testid="release-track-row"][data-track-position]'):
        if "playable" not in row.get("class", []):
            continue
        pos = clean(row["data-track-position"])
        name = row.select_one("p.description")
        tracks.append({"n": clean(f"{pos} {name.get_text(' ') if name else ''}"), "u": f"{BASE}/_audio/{rid}/{urllib.parse.quote(pos)}"})
    extra = {"styles": styles[:6], "genres": genres[:3]}
    if date:
        extra["date"] = date
    if desc and clean(desc.get_text(" ")):
        extra["blurb"] = clean(desc.get_text(" "))
    return tracks, extra


def _release(url, rid):
    return parse_release(page_text(url, referer=BASE + NEW), rid)


def scrape(cfg, state):
    results = {}
    lists = [(NEW, int(cfg.get("pages", 2)), False)]
    if cfg.get("preorders", True):
        lists.append((PRE, int(cfg.get("preorder_pages", 1)), True))
    for path, pages, pre in lists:
        for n in range(1, pages + 1):
            url = BASE + path + (f"?page={n}" if n > 1 else "")
            log(f"oneeyewitness: {url}")
            html = page_text(url, referer=BASE + "/")
            found = parse(html, pre=pre)
            if not found:
                if n == 1:
                    dump_debug(f"oneeyewitness-{path.split('/')[2]}-{n}.html", html)
                break
            for it in found:
                results.setdefault(it["id"], it)
            if not re.search(r'class="next"', html):
                break    # last page of this list

    # each record's own page once, for its styles (and tracks the list didn't carry)
    budget = [int(cfg.get("page_lookups_per_run", 100))]
    for it in results.values():
        complete = it.pop("_complete", False)
        rid = it["id"].split(":", 1)[1]
        tracks, extra = cached_tracks(state, "oneeyewitness_pages", it["id"], budget, lambda u=it["url"], r=rid: _release(u, r))
        if not complete and tracks:
            it["tracks"] = tracks[:14]
        styles, genres = extra.get("styles") or [], extra.get("genres") or []
        if styles or genres:
            it["tags"] = genre_groups(*styles, *genres)
            it["raw_tags"] = styles[:4] or genres[:2]
        if extra.get("blurb") and not it.get("blurb"):
            it["blurb"] = item("oneeyewitness", "x", blurb=extra["blurb"])["blurb"]
    return list(results.values())
