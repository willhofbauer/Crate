"""Check candidate shop pages from where the nightly run happens, before writing a reader.

    python -m scraper.probe URL [URL ...]

For each address: does the shop's robots.txt allow it, does a plain request get the page
or a refusal / bot screen, and what is on it (product links, audio clips, JSON fields).
Nothing here tries to get round a refusal: a refused page is reported and left alone."""
import collections
import json
import re
import sys
import urllib.parse
import urllib.robotparser

from bs4 import BeautifulSoup

from .common import USER_AGENTS, clean, log, page_title, refused_page, session

AUDIO = re.compile(r"\.(mp3|m4a|ogg|aac)(\?|$)", re.I)
LISTING_WORDS = re.compile(r"latest|new arrivals|new releases|just in|new in|this week|neuheiten", re.I)


def robots_ok(url):
    parts = urllib.parse.urlsplit(url)
    rp = urllib.robotparser.RobotFileParser()
    try:
        r = session.get(f"{parts.scheme}://{parts.netloc}/robots.txt", headers={"User-Agent": USER_AGENTS[0]}, timeout=20)
        if r.status_code >= 400:
            return "no robots.txt"
        rp.parse(r.text.splitlines())
        return "allowed" if rp.can_fetch("*", url) else "DISALLOWED by robots.txt"
    except Exception as e:
        return f"robots.txt unreadable ({e})"


def describe_json(data):
    if isinstance(data, dict) and "products" in data:
        ps = data["products"]
        log(f"  Shopify-style products.json: {len(ps)} products")
        for p in ps[:3]:
            body = p.get("body_html") or ""
            log(f"    - {clean(p.get('title'))[:80]!r} vendor={clean(p.get('vendor'))!r} type={p.get('product_type')!r} "
                f"tags={(p.get('tags') or [])[:5]} mp3s={len(re.findall(r'[.]mp3', body))} "
                f"youtube={'youtu' in body} soundcloud={'soundcloud' in body} bandcamp={'bandcamp' in body}")
        return
    if isinstance(data, list):
        log(f"  JSON list of {len(data)}; first item keys: {list(data[0].keys())[:15] if data and isinstance(data[0], dict) else ''}")
    elif isinstance(data, dict):
        log(f"  JSON keys: {list(data.keys())[:20]}")


def describe_html(url, html):
    soup = BeautifulSoup(html, "html.parser")
    host = urllib.parse.urlsplit(url).netloc
    links = []
    for a in soup.find_all("a", href=True):
        href = urllib.parse.urljoin(url, a["href"])
        if urllib.parse.urlsplit(href).netloc.endswith(host.replace("www.", "")):
            links.append((href, clean(a.get_text(" "))[:60]))
    prefixes = collections.Counter("/".join(urllib.parse.urlsplit(h).path.split("/")[:2]) for h, _ in links)
    log(f"  {len(links)} links on the site; most common paths: {prefixes.most_common(8)}")
    listing = [(h, t) for h, t in links if LISTING_WORDS.search(t) or LISTING_WORDS.search(h)]
    for h, t in list(dict.fromkeys(listing))[:8]:
        log(f"    listing link: {t!r} -> {h}")
    audio = [urllib.parse.urljoin(url, a["href"]) for a in soup.find_all("a", href=AUDIO)]
    audio += [urllib.parse.urljoin(url, s.get("src")) for s in soup.find_all(["audio", "source"], src=True)]
    log(f"  audio links/elements: {len(audio)} e.g. {audio[:3]}")
    attrs = collections.Counter()
    samples = {}
    for el in soup.find_all(True):
        for k, v in el.attrs.items():
            if k.startswith("data-") and re.search(r"audio|mp3|sound|sample|track|preview|src|play", k, re.I):
                attrs[k] += 1
                samples.setdefault(k, str(v)[:120])
    log(f"  data-* attributes about audio/tracks: {[(k, n, samples[k]) for k, n in attrs.most_common(8)]}")
    in_scripts = sorted(set(m.group(0) for m in re.finditer(r"https?://[^\s\"'<>]+?\.(?:mp3|m4a)", html)))[:3]
    log(f"  audio addresses anywhere in the page: {in_scripts}")
    classes = collections.Counter(c for el in soup.find_all(True) for c in el.get("class", []))
    log(f"  most common classes: {[c for c, _ in classes.most_common(25)]}")
    ids = [el.get("id") for el in soup.find_all(id=True)][:3000]
    patt = collections.Counter(re.sub(r"\d+", "N", i) for i in ids)
    log(f"  repeated id patterns: {[(p, n) for p, n in patt.most_common(6) if n > 3]}")


def snippet(html, selector, n=2, size=2200):
    soup = BeautifulSoup(html, "html.parser")
    els = soup.select(selector)
    log(f"  {len(els)} elements match {selector!r}")
    for el in els[:n]:
        text = re.sub(r"\s+", " ", str(el))
        log("  >>> " + text[:size])


def media(url):
    """How a clip host answers a phone: with and without a Referer, and to a byte-range request
    (iPhones only play audio from hosts that answer ranges). Just reports; changes nothing."""
    log(f"\n=== clip {url}")
    site = "{0.scheme}://{0.netloc}/".format(urllib.parse.urlsplit(url))
    for label, extra in (("no referrer", {}), ("from the shop's own site", {"Referer": site}),
                         ("from the app", {"Referer": "https://crate-wh.vercel.app/"})):
        try:
            r = session.get(url, headers={"User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
                                          "Range": "bytes=0-2047", **extra}, timeout=30, allow_redirects=True)
            head = r.content[:4]
            kind = "mp3/ID3" if head[:3] == b"ID3" or head[:2] in (b"\xff\xfb", b"\xff\xf3", b"\xff\xf2") else ("html" if b"<" in r.content[:200] else repr(head))
            log(f"  {label}: status {r.status_code}, {r.headers.get('content-type')}, accept-ranges={r.headers.get('accept-ranges')}, "
                f"content-range={r.headers.get('content-range')}, {len(r.content)} bytes, starts as {kind}, "
                f"final={r.url if r.url != url else 'same'}, server={r.headers.get('server')}, cf={r.headers.get('cf-ray') is not None}")
        except Exception as e:
            log(f"  {label}: request failed: {e}")


def probe(arg):
    url, _, selector = arg.partition("::")
    if selector == "media":
        return media(url)
    selector = selector.replace("+", " ")
    log(f"\n=== {url}")
    log(f"  robots: {robots_ok(url)}")
    try:
        r = session.get(url, headers={"User-Agent": USER_AGENTS[0], "Accept-Language": "en-GB,en;q=0.9"}, timeout=30)
    except Exception as e:
        log(f"  request failed: {e}")
        return
    ctype = r.headers.get("content-type", "")
    log(f"  status {r.status_code}, {len(r.content)} bytes, {ctype}, final address {r.url}")
    if r.status_code in (401, 403, 429) or r.status_code >= 500:
        log("  REFUSED: the shop turned this request away")
        return
    if "json" in ctype:
        try:
            describe_json(r.json())
        except ValueError:
            log("  said JSON but wasn't")
        return
    html = r.text
    log(f"  title: {page_title(html)!r}")
    if refused_page(html):
        log("  REFUSED: the shop answered with a bot screen")
        return
    if selector:
        snippet(html, selector)
        if "product-category" in selector or selector == "links":
            pass
        return
    describe_html(r.url, html)


if __name__ == "__main__":
    for u in sys.argv[1:]:
        probe(u)
