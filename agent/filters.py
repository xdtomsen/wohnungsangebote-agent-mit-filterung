"""Filter und Bewertung.

- Harte Filter (filters:)   -> Inserat fliegt raus, wenn nicht erfüllt.
- Wünsche (preferences:)    -> Inserat bleibt, bekommt aber Punkte/Häkchen.
"""
from __future__ import annotations

from datetime import date

from .hamburg import locate
from .models import Listing


def _d(s) -> date | None:
    if not s:
        return None
    if isinstance(s, date):
        return s
    try:
        return date.fromisoformat(str(s)[:10])
    except ValueError:
        return None


def matches(l: Listing, f: dict) -> tuple[bool, str]:
    """Harte Filter. Gibt (True, "") oder (False, Grund) zurück."""
    if l.price is not None:
        if "max_price" in f and l.price > f["max_price"]:
            return False, f"Miete {l.price} > {f['max_price']}"
        if "min_price" in f and l.price < f["min_price"]:
            return False, f"Miete {l.price} < {f['min_price']}"
    elif not f.get("allow_missing_values", True):
        return False, "Miete fehlt"

    if kinds := f.get("kinds"):
        if l.kind and l.kind not in kinds:
            return False, f"Art '{l.kind}' nicht gesucht"

    if (cut := _d(f.get("end_not_before"))) and (end := _d(l.available_to)) and end < cut:
        return False, f"befristet bis {end}"

    haystack = f"{l.title} {l.district}".lower()
    for word in f.get("exclude_keywords", []):
        if word.lower() in haystack:
            return False, f"Ausschlusswort '{word}'"
    return True, ""


def evaluate(d: dict, prefs: dict, office: dict) -> dict:
    """Bewertet ein gespeichertes Inserat (dict) nach den Wünschen.

    Jedes Kriterium: {"key","label","ok": True/False/None}; None = unbekannt.
    """
    loc = locate(d.get("district", ""), office["lat"], office["lon"])
    crit = []

    # Budget
    p = d.get("price")
    lo, hi = prefs.get("min_price"), prefs.get("max_price")
    crit.append({"key": "budget", "label": f"Budget {lo}–{hi} €" if lo else f"bis {hi} €",
                 "ok": None if p is None else ((lo is None or p >= lo) and (hi is None or p <= hi))})

    # Einzug
    start = _d(d.get("available_from"))
    a, b = _d(prefs.get("move_in_from")), _d(prefs.get("move_in_to"))
    crit.append({"key": "move_in", "label": prefs.get("move_in_label", "Einzug passt"),
                 "ok": None if start is None else ((a is None or start >= a) and (b is None or start <= b))})

    # Mitbewohner
    wg = d.get("wg_size")
    mx = prefs.get("max_flatmates")
    crit.append({"key": "flatmates", "label": f"max. {mx} Mitbewohner",
                 "ok": None if not wg else (wg - 1) <= mx})

    # Anbindung
    if loc["district_norm"]:
        good = any(x.startswith("U") or x == "S" for x in loc["lines"])
    else:
        good = None
    crit.append({"key": "transit", "label": "U-/S-Bahn im Viertel", "ok": good})

    # Nähe Büro
    dist = loc["distance_km"]
    crit.append({"key": "distance", "label": f"≤ {prefs.get('max_distance_km', 6)} km zum Büro",
                 "ok": None if dist is None else dist <= prefs.get("max_distance_km", 6)})

    # Unbefristet
    if prefs.get("prefer_unlimited", True):
        crit.append({"key": "unlimited", "label": "unbefristet", "ok": d.get("available_to") is None
                     if start is not None else None})

    known = [c for c in crit if c["ok"] is not None]
    score = sum(1 for c in known if c["ok"])
    return {**loc, "criteria": crit, "score": score, "score_max": len(crit),
            "move_in_ok": crit[1]["ok"]}
