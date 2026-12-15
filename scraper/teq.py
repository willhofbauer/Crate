"""T.E.Q (Tokyo, online only; run by former Technique staff). Release details from the shop's
public product list (Shopify), newest first, leaving out used records and goods. The artist,
styles and catalogue number are only shown on each record's own page, so that page is opened
once per record and remembered. The shop has no sound clips of its own: its records play when
another shop has the same record, or through the Bandcamp version the morning run finds."""
import html as htmllib
import re

from bs4 import BeautifulSoup

from .common import clean, days_ago, dump_debug, genre_groups, get, item, log, page_text, smart_case, today

BASE = "https://teq-tokyo.com"
RECORD_TYPE = re.compile(r"レコード|LP|EP|12|10|7|vinyl|ヴァイナル|アナログ|cassette|カセット|CD", re.I)
USED = re.compile(r"\bused\b|中古|ユーズド", re.I)
# bags, slipmats and so on: tagged GOODS (a record bag's type, レコードバッグ, also says "record")
GOODS = re.compile(r"^goods$|グッズ|バッグ|ポーチ|\bbags?\b|\bpouch\b", re.I)
AUDIO_RE = re.compile(r"""https?:(?:\\?/){2}[^"'\s<>()]+?\.(?:mp3|m4a|ogg)(?:\?[^"'\s<>()]*)?""", re.I)
YT_RE = re.compile(r"(?:youtube(?:-nocookie)?\.com/(?:embed/|watch\?v=)|youtu\.be/)([A-Za-z0-9_-]{11})")
VARIOUS = {"その他", "va", "v.a.", "various", "various artists", "ヴァリアス", "オムニバス"}

# the labels on a record's page, in English (/en) or Japanese
LABELS = {
    "artist": r"artists?|アーティスト",
    "label": r"labels?|レーベル",
    "cat": r"cat\.?\s*(?:no\.?|#|number)?|catalog(?:ue)?\s*(?:no\.?|number)?|品番|規格番号",
    "format": r"formats?|フォーマット|形態",
    "styles": r"styles?|genres?|ジャンル|スタイル",
    "tracks": r"track\s*list(?:ing)?|tracks|収録曲|トラックリスト",
}
LABEL_RE = re.compile(r"^(" + "|".join(f"(?P<{k}>{v})" for k, v in LABELS.items()) + r")\s*(?:[:：]\s*(?P<rest>.*))?$", re.I)
# anything else that reads as a label, a price, a tracklist line or prose ends a value
OTHER_LABEL = re.compile(r"^(?:title|タイトル|released?|release date|発売日|リリース日?|country|国|condition|コンディション|状態|"
                         r"type|year|年|price|価格|notes?|備考|vendor|販売元|description|商品説明|sku)\s*[:：]?$|[:：]$", re.I)
STOP_RE = re.compile(r"[¥￥]|税込|通常価格|販売価格|regular price|sale price|add to cart|カートに追加|sold out|売り切れ|在庫", re.I)
TRACK_LINE = re.compile(r"^(?:[A-H]{1,2}\d{0,2}|\d{1,2})(?:[.:)\-]|\s|$)")
LATIN = re.compile(r"""^[A-Za-z0-9&'’"″ .,()\-/+]+$""")
LIMITS = {"artist": 8, "styles": 12, "format": 8, "label": 1, "cat": 1, "tracks": 0}


def _strings(nodes):
    out = []
    for s in nodes:
        if s.parent is not None and s.parent.name in ("script", "style", "noscript", "template"):
            continue
        t = clean(s)
        if t:
            out.append(t)
        if len(out) > 800:
            break
    return out


def _fields(strings):
    found = {}
    i = 0
    while i < len(strings):
        m = LABEL_RE.match(strings[i])
        field = next((k for k in LABELS if m.group(k)), None) if m else None
        if not field or field in found:
            i += 1
            continue
        values = [m.group("rest")] if m.group("rest") else []
        j = i + 1
        while j < len(strings) and len(values) < LIMITS[field]:
            s = strings[j]
            if LABEL_RE.match(s) or OTHER_LABEL.search(s) or STOP_RE.search(s) or len(s) > 80:
                break
            if field != "artist" and (TRACK_LINE.match(s) or (field in ("styles", "format") and not LATIN.match(s))):
                break
            values.append(s)
            j += 1
        found[field] = [v for v in (clean(x).strip(" ,/|・") for x in values) if v]
        i = max(j, i + 1)
    return found


def parse_page(page_html):
    """artist, label, cat, format and styles from the labelled details on a record's page,
    plus any clips or YouTube videos the page happens to carry."""
    raw = htmllib.unescape(page_html or "")
    soup = BeautifulSoup(page_html or "", "html.parser")
    h1 = soup.find("h1")
    found = _fields(_strings(h1.find_all_next(string=True))) if h1 else {}
    if not any(found.get(k) for k in ("artist", "styles")):
        found = _fields(_strings(soup.find_all(string=True)))

    def parts(field):
        out = []
        for v in found.get(field, []):
            for p in re.split(r"\s*[,/、]\s*", v) if field in ("styles", "format") else [v]:
                if p and p not in out:
                    out.append(p)
        return out

    artist = re.sub(r"\s*,\s*", ", ", ", ".join(parts("artist"))).strip(", ")
    if artist.lower() in VARIOUS:
        artist = "Various"
    out = {
        "artist": smart_case(artist),
        "label": ", ".join(parts("label")),
        "cat": ", ".join(parts("cat")),
        "format": parts("format"),
        "styles": [s for s in parts("styles") if len(s) <= 40][:8],
    }
    out = {k: v for k, v in out.items() if v}
    tracks = []
    for u in AUDIO_RE.findall(raw):
        u = u.replace("\\/", "/")
        if u not in [t["u"] for t in tracks]:
            tracks.append({"n": f"Track {len(tracks) + 1}", "u": u})
    yt = []
    for v in YT_RE.findall(raw):
        if v not in yt:
            yt.append(v)
    if yt:
        out["yt"] = yt[:4]
    return tracks[:12], out


def _details(state, pid, url, budget):
    """One look at each record's page, remembered. A page that gave nothing is tried again
    after three days."""
    cache = state.setdefault("teq_pages", {})
    hit = cache.get(pid)
    if hit is not None and (hit.get("x") or hit.get("t") or days_ago(hit.get("d")) < 3):
        hit["u"] = today()
        return hit.get("t") or [], hit.get("x") or {}
    if budget[0] <= 0:
        return [], {}
    budget[0] -= 1
    try:
        tracks, extra = parse_page(page_text(url, referer=BASE + "/collections/new-releases"))
    except RuntimeError:
        raise
    except Exception as e:
        log(f"  page lookup failed for {url}: {e}")
        tracks, extra = [], {}
    cache[pid] = {"t": tracks, "x": extra, "d": today(), "u": today()}
    return tracks, extra


def is_new_record(p):
    tags = p.get("tags") or []
    if isinstance(tags, str):
        tags = [t.strip() for t in tags.split(",")]
    ptype = clean(p.get("product_type"))
    if any(USED.search(t) or GOODS.search(t) for t in [ptype, *tags]):
        return False
    return not ptype or bool(RECORD_TYPE.search(ptype))


def tidy_title(title):
    """Some of the shop's titles end in a stray slash or two ("Future EP / /")."""
    return re.sub(r"(?:\s*/)+\s*$", "", clean(title)) or clean(title)


def parse(products):
    out = []
    for p in products:
        if not is_new_record(p):
            continue
        tags = p.get("tags") or []
        if isinstance(tags, str):
            tags = [t.strip() for t in tags.split(",")]
        up = {t.upper() for t in tags}
        variants = p.get("variants") or []
        price = variants[0].get("price") if variants else ""
        try:
            price = f"¥{round(float(price)):,}" if price else ""
        except ValueError:
            price = ""
        sku = clean(variants[0].get("sku")) if variants else ""
        images = p.get("images") or []
        handle = p.get("handle")
        out.append(item(
            "teq", p.get("id"),
            title=tidy_title(p.get("title")), label=clean(p.get("vendor")), url=f"{BASE}/products/{handle}",
            cat=sku if re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9 .\-_]{1,20}", sku or "") else "",
            cover=(images[0].get("src") if images else "") or "",
            blurb=clean(BeautifulSoup(p.get("body_html") or "", "html.parser").get_text(" ")),
            price=price, formats=["vinyl"],
            pre=("PREORDER" in up or "PRE-ORDER" in up) or None,
            note="Restock" if "RESTOCK" in up else ("Vinyl only" if "VINYL-ONLY" in up else None),
            soldout=(not any(v.get("available", True) for v in variants)) if variants else None,
        ))
        out[-1]["_published"] = p.get("published_at") or p.get("created_at") or ""
    return out


def scrape(cfg, state):
    products = []
    for page in range(1, int(cfg.get("pages", 2)) + 1):
        url = f"{BASE}/products.json?limit=250&page={page}"
        log(f"teq: {url}")
        got = get(url, referer=BASE + "/").json().get("products", [])
        products += got
        if len(got) < 250:
            break
    # goods kept by an earlier run leave the feed
    for p in products:
        if not is_new_record(p):
            state.get("items", {}).pop(f"teq:{p.get('id')}", None)
    items = parse(products)
    items.sort(key=lambda i: i.pop("_published", ""), reverse=True)
    if not cfg.get("preorders", True):
        items = [i for i in items if not i.get("pre")]
    items = items[: int(cfg.get("limit", 150))]

    budget = [int(cfg.get("page_lookups_per_run", 100))]
    opened = gave = 0
    for it in items:
        before = budget[0]
        tracks, x = _details(state, it["id"], it["url"], budget)
        if budget[0] < before:
            opened += 1
            gave += 1 if (x.get("artist") or x.get("styles")) else 0
        if x.get("artist"):
            it["artist"] = x["artist"]
        if x.get("cat"):
            it["cat"] = x["cat"]
        if x.get("styles"):
            it["raw_tags"] = x["styles"][:5]
            it["tags"] = genre_groups(*x["styles"])
        if any(re.search(r"\b(file|mp3|wav|aiff|flac|digital)\b", f, re.I) for f in x.get("format", [])):
            it["formats"] = ["digital"]
        if tracks:
            it["tracks"] = tracks
        if x.get("yt"):
            it["embed"] = {"t": "yt", "ids": x["yt"]}
    log(f"  opened {opened} record pages, {gave} gave an artist or styles")
    if opened >= 3 and not gave:
        # the record pages have changed (or never matched): keep one for fixing the reader
        try:
            dump_debug("teq_record_page.html", page_text(items[0]["url"], referer=BASE + "/"))
        except Exception:
            pass
    cache = state.get("teq_pages", {})
    state["teq_pages"] = {k: v for k, v in cache.items() if days_ago(v.get("u") or v.get("d")) < 45}
    return items
