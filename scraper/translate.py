"""English versions of Japanese artist, title and label names, made once each morning with
the free MyMemory translation service and remembered. Longer descriptions are translated
on the phone when you tap Translate, so this stays inside the service's free daily limit."""
import re
import time

from .common import days_ago, log, session, today

JA = re.compile(r"[぀-ヿ㐀-䶿一-鿿ｦ-ﾟ]")
API = "https://api.mymemory.translated.net/get"


class OutOfQuota(Exception):
    pass


def has_japanese(text):
    return bool(text and JA.search(text))


def _translate(text, email=None):
    params = {"q": text, "langpair": "ja|en"}
    if email:
        params["de"] = email
    r = session.get(API, params=params, timeout=20)
    data = r.json() if r.ok else {}
    out = ((data.get("responseData") or {}).get("translatedText") or "").strip()
    if r.status_code == 429 or data.get("quotaFinished") or "MYMEMORY WARNING" in out.upper() or data.get("responseStatus") in (429, "429"):
        raise OutOfQuota()
    if data.get("responseStatus") not in (200, "200") or not out:
        raise RuntimeError(f"translation failed ({data.get('responseStatus')})")
    return out


def translate_releases(releases, state, cfg):
    if not cfg.get("enabled", True):
        return
    cache = state.setdefault("translations", {})
    budget = int(cfg.get("chars_per_run", 4500))
    used = done = 0
    stopped = False
    for rel in releases:
        en = {}
        for field in ("artist", "title", "label"):
            text = (rel.get(field) or "").strip()
            if not has_japanese(text) or len(text) > 160:
                continue
            hit = cache.get(text)
            if hit:
                en[field] = hit["t"]
                hit["d"] = today()
                continue
            if stopped or used + len(text) > budget:
                continue
            try:
                en[field] = _translate(text, cfg.get("email"))
                cache[text] = {"t": en[field], "d": today()}
                used += len(text)
                done += 1
                time.sleep(0.4)
            except OutOfQuota:
                log("  translation service's daily limit reached; the rest will follow tomorrow")
                stopped = True
            except Exception as e:
                log(f"  translation failed for {text!r}: {e}")
        if en:
            rel["en"] = en
    state["translations"] = {k: v for k, v in cache.items() if days_ago(v.get("d")) < 60}
    log(f"translations: {done} new, {used} characters")
