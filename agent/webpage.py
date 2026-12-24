"""Erzeugt die Ergebnis-Webseite (site/index.html) aus den gespeicherten Treffern."""
from __future__ import annotations

import json
import re
import shutil
from datetime import datetime, timedelta, timezone
from pathlib import Path

from .filters import evaluate, matches
from .storage import Storage

try:
    from zoneinfo import ZoneInfo
    TZ = ZoneInfo("Europe/Berlin")
except Exception:  # z.B. Windows ohne tzdata
    TZ = timezone.utc

WEB_DIR = Path(__file__).resolve().parent.parent / "web"

KEEP = ("id", "title", "url", "source", "price", "size_m2", "kind", "wg_size",
        "available_from", "available_to", "district", "found_at")


def build_items(listings: list[dict], cfg: dict) -> list[dict]:
    page_cfg = cfg.get("page", {})
    cutoff = (datetime.now(timezone.utc) - timedelta(days=page_cfg.get("max_age_days", 45))).isoformat()
    office = cfg["office"]
    prefs = cfg.get("preferences", {})
    items = []
    for d in listings:
        if d.get("found_at", "") < cutoff:
            continue
        if not str(d.get("url", "")).startswith(("http://", "https://")):
            continue
        if not matches(Storage._to_listing(d), cfg.get("filters", {}))[0]:
            continue  # falls die Filter seitdem strenger wurden
        item = {k: d.get(k) for k in KEEP}
        item.update(evaluate(d, prefs, office))
        item["also"] = []
        items.append(item)
    return merge_duplicates(items)


def _dup_key(i: dict) -> tuple:
    title = re.sub(r"[^a-z0-9äöüß]", "", (i.get("title") or "").lower())
    return (title[:60], i.get("price"))


def merge_duplicates(items: list[dict]) -> list[dict]:
    """Gleiche Anzeige auf mehreren Portalen -> eine Karte mit 'auch auf ...'."""
    # Inserate mit mehr Infos zuerst, damit sie die "Haupt"-Karte werden
    items = sorted(items, key=lambda i: (i["score"], i.get("available_from") is not None,
                                         i.get("wg_size") is not None), reverse=True)
    out, by_key = [], {}
    for i in items:
        k = _dup_key(i)
        if k[0] and k in by_key:
            main = by_key[k]
            if i["url"] != main["url"] and all(a["url"] != i["url"] for a in main["also"]):
                if i["source"] != main["source"]:
                    main["also"].append({"source": i["source"], "url": i["url"]})
            main["found_at"] = min(main["found_at"], i["found_at"])
            continue
        by_key[k] = i
        out.append(i)
    return out


def build_page(listings: list[dict], cfg: dict, out_dir: str = "site") -> str:
    page_cfg = cfg.get("page", {})
    office = cfg["office"]
    meta = {
        "title": page_cfg.get("title", "Wohnungssuche"),
        "subtitle": page_cfg.get("subtitle", ""),
        "updated": datetime.now(TZ).strftime("%d.%m.%Y, %H:%M Uhr"),
        "updated_iso": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "chips": page_cfg.get("chips", []),
        "match_tab": page_cfg.get("match_tab", "Passend"),
        "office": {"name": office.get("name", "Büro"), "address": office.get("address", ""),
                   "lat": office["lat"], "lon": office["lon"]},
        "interval": page_cfg.get("interval_text", ""),
        "max_flatmates": cfg.get("preferences", {}).get("max_flatmates"),
        "sources": sorted({s["name"] for s in cfg.get("sites", []) if s.get("enabled", True)}),
    }
    items = build_items(listings, cfg)
    # "</" escapen, damit Daten das <script>-Tag nicht beenden können
    data_json = json.dumps({"meta": meta, "items": items}, ensure_ascii=False).replace("</", "<\\/")

    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    html = (WEB_DIR / "template.html").read_text(encoding="utf-8").replace("__DATA__", data_json)
    (out / "index.html").write_text(html, encoding="utf-8")
    (out / "listings.json").write_text(json.dumps(items, ensure_ascii=False, indent=1), encoding="utf-8")
    shutil.copytree(WEB_DIR / "vendor", out / "vendor", dirs_exist_ok=True)
    return str(out / "index.html")
