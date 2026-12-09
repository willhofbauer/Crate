"""Zophar's Domain game music for the Games tab: every game in each console and computer section
(name, other names, year, developer), read from the section's listing pages once a week and
written to docs/data/games/. The tracks of a game are read when it comes up in the app, through
docs/api/zophar.js, so this stays small. Robots.txt allows all of this; pages are fetched one
at a time with a pause between them."""
import datetime
import json
import os
import re

from bs4 import BeautifulSoup

from .common import clean, get, log

BASE = "https://www.zophar.net"
# (section, kind) in the order they appear on Zophar; the "emulated file format" sections repeat these
SECTIONS = [
    ("nintendo-nes-nsf", "console"), ("nintendo-snes-spc", "console"), ("gameboy-gbs", "console"),
    ("gameboy-advance-gsf", "console"), ("nintendo-ds-2sf", "console"), ("nintendo-3ds-3sf", "console"),
    ("nintendo-64-usf", "console"), ("nintendo-gamecube-gcn", "console"), ("nintendo-wii", "console"),
    ("playstation-psf", "console"), ("playstation2-psf2", "console"), ("playstation3-psf3", "console"),
    ("playstation-portable-psp", "console"), ("sega-game-gear-sgc", "console"), ("sega-master-system-vgm", "console"),
    ("sega-mega-drive-genesis", "console"), ("sega-saturn-ssf", "console"), ("sega-dreamcast-dsf", "console"),
    ("turbografx-16-hes", "console"), ("xbox", "console"), ("xbox-360", "console"),
    ("amiga", "computer"), ("arcade", "computer"), ("atari-st", "computer"), ("atari-8bit", "computer"),
    ("commodore-64", "computer"), ("fm-towns", "computer"), ("ms-dos", "computer"), ("msx2", "computer"),
    ("pc-8801", "computer"), ("pc-9801", "computer"), ("cd-i", "computer"), ("sharp-x1", "computer"),
    ("windows", "computer"), ("x68000", "computer"), ("spectrum", "computer"),
]
SLUG = re.compile(r"^[a-z0-9][a-z0-9\-]*$")
VERSION = 2  # bump to make the next run re-read every section


def parse_listing(html, section):
    """Games on one listing page, the page count, and the section's name."""
    soup = BeautifulSoup(html, "html.parser")
    games = []
    for tr in soup.select("tr.regularrow, tr.regularrow_image"):  # games with a cover use the second
        a = tr.select_one("td.name a[href]")
        if not a:
            continue
        m = re.match(rf"^(?:https?://www\.zophar\.net)?/music/{re.escape(section)}/([^/?#]+)/?$", a["href"])
        if not m or not SLUG.match(m.group(1)):
            continue
        alt = tr.select_one("td.name .alternative_names")
        year = clean(tr.select_one("td.year").get_text(" ")) if tr.select_one("td.year") else ""
        dev = clean(tr.select_one("td.developer").get_text(" ")) if tr.select_one("td.developer") else ""
        img = tr.select_one("td.image img[src]")
        cm = re.match(rf"^https://fi\.zophar\.net/soundcovers/{re.escape(section)}/thumbs_small/([^/?#\"']+)$", img["src"]) if img else None
        games.append([m.group(1), clean(a.get_text(" ")), clean(alt.get_text(" ")) if alt else "",
                      int(year) if re.fullmatch(r"\d{4}", year) else 0, dev, cm.group(1) if cm else ""])
    pages = 1
    c = soup.select_one(".counter")
    if c:
        m = re.search(r"of\s+(\d+)", c.get_text(" "))
        if m:
            pages = int(m.group(1))
    title = clean(soup.title.get_text(" ")) if soup.title else section
    name = re.sub(r"\s+Music\s*-\s*Zophar.*$", "", title) or section
    return games, pages, name


def collect_section(section):
    games, seen, name, pages, page = [], set(), section, 1, 1
    while page <= pages and page <= 60:
        url = f"{BASE}/music/{section}" + (f"?page={page}" if page > 1 else "")
        got, pages, name = parse_listing(get(url, referer=f"{BASE}/music").text, section)
        for g in got:
            if g[0] not in seen:
                seen.add(g[0])
                games.append(g)
        page += 1
    return games, name


def _write(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    try:
        with open(path, encoding="utf-8") as f:
            if f.read() == text:
                return False
    except OSError:
        pass
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(path + ".tmp", path)
    return True


def update(cfg, state, out_dir):
    """Refresh the game lists when they're older than refresh_days (7); sections that failed are
    tried again the next night. A section that fails keeps its last list."""
    if not cfg.get("enabled", True):
        return
    z = state.setdefault("zophar", {})
    days = int(cfg.get("refresh_days", 7))
    last = z.get("at")
    due = (not last or z.get("v") != VERSION or (datetime.date.today() - datetime.date.fromisoformat(last)).days >= days
           or not os.path.exists(os.path.join(out_dir, "index.json")))
    todo = [x for x in SECTIONS if due or x[0] in z.get("retry", [])]
    if not todo:
        return
    index = []
    try:
        with open(os.path.join(out_dir, "index.json"), encoding="utf-8") as f:
            index = json.load(f).get("sections", [])
    except (OSError, ValueError):
        pass
    old = {s["s"]: s for s in index}
    fresh, failed = {}, []
    for section, kind in todo:
        try:
            games, name = collect_section(section)
            if not games:
                raise ValueError("no games found")
            games.sort(key=lambda g: (g[1].lower(), g[0]))
            _write(os.path.join(out_dir, f"{section}.json"), {"s": section, "name": name, "games": games})
            fresh[section] = {"s": section, "name": name, "kind": kind, "n": len(games), "at": datetime.date.today().isoformat()}
            log(f"games: {name}: {len(games)} games")
        except Exception as e:  # keep the last good list and try again tomorrow
            log(f"games: {section} failed: {e}")
            failed.append(section)
    out = [fresh.get(s) or old.get(s) for s, _ in SECTIONS if fresh.get(s) or old.get(s)]
    if out:
        _write(os.path.join(out_dir, "index.json"), {"updated": datetime.date.today().isoformat(), "sections": out})
    if due:
        z["at"] = datetime.date.today().isoformat()
        z["v"] = VERSION
    z["retry"] = failed
