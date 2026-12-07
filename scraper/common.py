"""Shared helpers: polite HTTP, text normalising, genre mapping, debug dumps."""
import datetime
import difflib
import html as htmllib
import os
import random
import re
import time
import unicodedata

import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEBUG_DIR = os.path.join(ROOT, "debug")

USER_AGENTS = [
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0",
]

session = requests.Session()


def log(*args):
    print(*args, flush=True)


def today():
    return datetime.date.today().isoformat()


def days_ago(iso_date):
    try:
        return (datetime.date.today() - datetime.date.fromisoformat(iso_date)).days
    except (TypeError, ValueError):
        return 0


def get(url, *, referer=None, tries=3, timeout=30, **kwargs):
    """GET with browser-like headers, retries and a little jitter. Raises on failure."""
    last = None
    for attempt in range(tries):
        headers = {
            "User-Agent": random.choice(USER_AGENTS),
            "Accept": "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
            "Accept-Language": "en-GB,en;q=0.9",
        }
        if referer:
            headers["Referer"] = referer
        headers.update(kwargs.pop("headers", {}) or {})
        try:
            r = session.get(url, headers=headers, timeout=timeout, **kwargs)
            if r.status_code in (403, 429) or r.status_code >= 500:
                raise requests.HTTPError(f"{r.status_code} for {url}")
            r.raise_for_status()
            time.sleep(random.uniform(0.6, 1.4))
            return r
        except requests.RequestException as e:
            last = e
            log(f"  retry {attempt + 1}/{tries}: {e}")
            time.sleep(2 * (attempt + 1) + random.uniform(0, 1.5))
    raise last


REFUSAL = re.compile(r"sucuri|website firewall|just a moment|attention required|access denied|captcha|checking your browser|verify you are human|request blocked", re.I)


def page_title(html):
    m = re.search(r"<title[^>]*>(.*?)</title>", html or "", re.I | re.S)
    return clean(m.group(1)) if m else ""


def refused_page(html):
    """True when a shop answered with its bot screen instead of the page. We stop there."""
    return bool(REFUSAL.search(page_title(html))) or (len(html or "") < 20000 and bool(REFUSAL.search((html or "")[:4000])))


TURNED_AWAY = "This shop turns away automatic requests, so it was skipped"


def page_text(url, referer=None, **kwargs):
    """Fetch a page politely. A refusal or a bot screen stops this shop for the run."""
    try:
        r = get(url, referer=referer, tries=2, **kwargs)
    except requests.HTTPError as e:
        if any(code in str(e) for code in ("401", "403", "429")):
            raise RuntimeError(TURNED_AWAY)
        raise
    if refused_page(r.text):
        raise RuntimeError(TURNED_AWAY)
    return r.text


def cached_tracks(state, cache_name, item_id, budget, fetch):
    """Per-release clip lookups, cached so each release page is only opened once.
    budget is a one-item list holding how many lookups this run may still make."""
    cache = state.setdefault(cache_name, {})
    hit = cache.get(item_id)
    if hit is not None and (hit.get("tracks") or days_ago(hit.get("d")) < 10):
        return hit.get("tracks") or [], hit.get("extra") or {}
    if budget[0] <= 0:
        return [], {}
    budget[0] -= 1
    try:
        tracks, extra = fetch()
    except RuntimeError:
        raise
    except Exception as e:
        log(f"  clip lookup failed for {item_id}: {e}")
        tracks, extra = [], {}
    cache[item_id] = {"tracks": tracks, "extra": extra, "d": today()}
    return tracks, extra


def dump_debug(name, text):
    """Keep the raw page when a parser finds nothing, so it can be fixed later."""
    os.makedirs(DEBUG_DIR, exist_ok=True)
    path = os.path.join(DEBUG_DIR, re.sub(r"[^a-z0-9_.-]+", "_", name.lower()))
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    log(f"  saved {path} for debugging (page title: {page_title(text)!r}, {len(text)} characters)")


def clean(text):
    if text is None:
        return ""
    text = htmllib.unescape(str(text))
    return re.sub(r"\s+", " ", text).strip()


def strip_accents(s):
    return "".join(c for c in unicodedata.normalize("NFKD", s) if not unicodedata.combining(c))


_FORMAT_WORDS = r"\b(e\.?p|l\.?p|2xlp|3xlp|12|10|7|vinyl|album|single|remixes?|reissue|repress|limited|edition|ltd)\b"


def norm(s, *, title=False):
    """Loose form of a name for matching across shops."""
    s = strip_accents(clean(s)).lower()
    s = s.replace("&", " and ")
    s = re.sub(r"\(.*?\)|\[.*?\]", " ", s)          # bracketed extras
    s = re.sub(r"\b(feat|ft|featuring)\b.*$", " ", s)
    s = re.sub(r"^the\s+", "", s)
    if title:
        s = re.sub(_FORMAT_WORDS, " ", s)
    s = re.sub(r"[^a-z0-9]+", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    if s in ("various artists", "various", "va", "v a"):
        s = "various"
    return s


def release_key(artist, title):
    return f"{norm(artist)}|{norm(title, title=True)}"


def similar(a, b):
    if not a or not b:
        return 0.0
    return difflib.SequenceMatcher(None, a, b).ratio()


def smart_case(s):
    """Juno shouts artist names in capitals; soften that for display."""
    s = clean(s)
    if s and s.isupper() and len(s) > 3:
        keep = {"DJ", "MC", "UK", "USA", "NYC", "LA", "DFA", "EP", "LP", "VA", "II", "III", "IV", "AKA", "MPC", "ESP"}
        words = []
        for w in s.split(" "):
            core = re.sub(r"[^A-Z]", "", w)
            if w in keep or (core and len(core) <= 4 and not re.search(r"[AEIOUY]", core)):
                words.append(w)          # acronyms such as LCD, XL, KMFDM stay as they are
            else:
                words.append("-".join(p.capitalize() for p in w.split("-")))
        return " ".join(words)
    return s


PRICE_RE = re.compile(r"(£|€|\$)\s?(\d+(?:[.,]\d{1,2})?)")


def find_price(text):
    m = PRICE_RE.search(text or "")
    if not m:
        return ""
    num = m.group(2).replace(",", ".")
    if "." in num:
        whole, dec = num.split(".", 1)
        num = f"{whole}.{dec.ljust(2, '0')[:2]}"
    return f"{m.group(1)}{num}"


DIGITAL_WORDS = re.compile(r"\b(mp3|aiff|wav|flac|alac|digital|download|lossless)\b", re.I)
PHYSICAL_WORDS = re.compile(r'(\b(vinyl|lp|2xlp|3xlp|ep|cd|cassette|tape)\b|\d{1,2}"|\d{1,2}\s?inch)', re.I)


def formats_from_text(text):
    found = []
    if PHYSICAL_WORDS.search(text or ""):
        found.append("vinyl")
    if DIGITAL_WORDS.search(text or ""):
        found.append("digital")
    return found


# Genre groups used by the app's filter chips. Order matters: first match wins for display.
GENRE_GROUPS = {
    "dub": ["dub", "reggae", "dancehall", "roots reggae", "steppers", "rocksteady", "ska", "lovers rock", "sound system"],
    "techno": ["techno", "electro", "ebm", "industrial", "acid", "detroit"],
    "house": ["house", "garage", "disco", "minimal", "balearic", "chicago", "boogie"],
    "bass": ["uk garage", "ukg", "2 step", "2-step", "speed garage", "bassline", "grime", "dubstep", "jungle",
             "drum and bass", "drum & bass", "dnb", "breakbeat", "breaks", "uk funky", "bass music", "140", "uk bass"],
    "leftfield": ["ambient", "drone", "experimental", "leftfield", "electronica", "idm", "downbeat", "avant",
                  "modern classical", "field recording", "electroacoustic", "new age", "musique concrete", "noise",
                  "broken beat", "jazz", "kosmische", "minimalism"],
}


def genre_groups(*texts):
    blob = " ".join(clean(t).lower() for t in texts if t)
    groups = []
    for group, words in GENRE_GROUPS.items():
        if any(re.search(rf"\b{re.escape(w)}\b", blob) for w in words):
            groups.append(group)
    return groups


def item(shop, sid, **fields):
    """One shop listing. Fields: artist, title, label, cat, url, cover, blurb, price, formats,
    tags, raw_tags, tracks [{n,u}], embed, soldout, pre, note."""
    base = {
        "id": f"{shop}:{sid}",
        "shop": shop,
        "artist": "",
        "title": "",
        "label": "",
        "cat": "",
        "url": "",
        "cover": "",
        "blurb": "",
        "price": "",
        "formats": [],
        "tags": [],
        "tracks": [],
    }
    base.update({k: v for k, v in fields.items() if v not in (None, "", [], {})})
    if base.get("blurb"):
        b = clean(base["blurb"])
        base["blurb"] = b if len(b) <= 260 else b[:257].rsplit(" ", 1)[0] + "…"
    base["tracks"] = base["tracks"][:14]
    return base


def browser():
    """A headless Chromium for shops that need a real browser. Returns (playwright, browser)."""
    from playwright.sync_api import sync_playwright  # imported lazily: only some shops need it

    pw = sync_playwright().start()
    b = pw.chromium.launch(headless=True, args=["--disable-blink-features=AutomationControlled"])
    return pw, b


def new_page(b):
    ctx = b.new_context(
        user_agent=USER_AGENTS[0],
        locale="en-GB",
        viewport={"width": 1280, "height": 900},
    )
    return ctx.new_page()
