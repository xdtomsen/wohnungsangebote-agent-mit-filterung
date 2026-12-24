"""Hamburger Stadtteile: ungefähre Lage und Schnellbahn-Anbindung.

Damit schätzen wir Entfernung zum Büro und ÖPNV-Anbindung, ohne einen
externen Kartendienst abzufragen. Koordinaten = ungefähre Stadtteil-Mitte.
Linien = U-/S-Bahn-Linien mit Halt im oder direkt am Stadtteil (Busse gibt es überall).
"""
from __future__ import annotations

import math
import re

# name: (lat, lon, [Linien])
DISTRICTS: dict[str, tuple[float, float, list[str]]] = {
    "Altstadt":        (53.5497, 9.9990, ["U1", "U2", "U3", "U4", "S"]),
    "Neustadt":        (53.5510, 9.9830, ["U1", "U2", "U3", "U4", "S"]),
    "HafenCity":       (53.5413, 9.9990, ["U4"]),
    "St. Georg":       (53.5560, 10.0130, ["U1", "U2", "U3", "U4", "S"]),
    "St. Pauli":       (53.5540, 9.9640, ["U3", "S"]),
    "Sternschanze":    (53.5630, 9.9650, ["U3", "S"]),
    "Eimsbüttel":      (53.5730, 9.9530, ["U2"]),
    "Rotherbaum":      (53.5700, 9.9900, ["U1", "S"]),
    "Harvestehude":    (53.5800, 9.9850, ["U1", "U3"]),
    "Hoheluft-West":   (53.5830, 9.9670, ["U3"]),
    "Hoheluft-Ost":    (53.5850, 9.9770, ["U3"]),
    "Eppendorf":       (53.5900, 9.9850, ["U1", "U3"]),
    "Winterhude":      (53.5930, 10.0100, ["U3"]),
    "Uhlenhorst":      (53.5720, 10.0200, ["U3"]),
    "Hohenfelde":      (53.5620, 10.0300, ["U1", "U3"]),
    "Barmbek-Süd":     (53.5800, 10.0430, ["U3"]),
    "Barmbek-Nord":    (53.5950, 10.0450, ["U3", "S"]),
    "Eilbek":          (53.5700, 10.0480, ["U1", "U2"]),
    "Dulsberg":        (53.5800, 10.0600, ["U1", "S"]),
    "Wandsbek":        (53.5760, 10.0810, ["U1"]),
    "Marienthal":      (53.5650, 10.0900, ["U1"]),
    "Borgfelde":       (53.5540, 10.0350, ["U2", "U4", "S"]),
    "Hamm":            (53.5560, 10.0560, ["U2", "U4"]),
    "Hammerbrook":     (53.5440, 10.0280, ["S"]),
    "Rothenburgsort":  (53.5350, 10.0450, ["S"]),
    "Horn":            (53.5520, 10.0900, ["U2", "U4"]),
    "Billstedt":       (53.5400, 10.1050, ["U2", "U4"]),
    "Altona-Altstadt": (53.5480, 9.9450, ["S"]),
    "Altona-Nord":     (53.5600, 9.9450, ["S"]),
    "Ottensen":        (53.5530, 9.9250, ["S"]),
    "Bahrenfeld":      (53.5640, 9.9100, ["S"]),
    "Othmarschen":     (53.5550, 9.8900, ["S"]),
    "Groß Flottbek":   (53.5650, 9.8800, ["S"]),
    "Stellingen":      (53.5900, 9.9300, ["U2", "S"]),
    "Lokstedt":        (53.5980, 9.9550, ["U2"]),
    "Niendorf":        (53.6200, 9.9550, ["U2"]),
    "Eidelstedt":      (53.6080, 9.9050, ["S"]),
    "Schnelsen":       (53.6350, 9.9200, []),
    "Groß Borstel":    (53.6150, 9.9750, []),
    "Alsterdorf":      (53.6100, 10.0000, ["U1"]),
    "Ohlsdorf":        (53.6200, 10.0300, ["U1", "S"]),
    "Fuhlsbüttel":     (53.6300, 10.0200, ["U1", "S"]),
    "Langenhorn":      (53.6600, 10.0000, ["U1"]),
    "Bramfeld":        (53.6150, 10.0750, []),
    "Steilshoop":      (53.6100, 10.0550, []),
    "Farmsen-Berne":   (53.6050, 10.1150, ["U1"]),
    "Jenfeld":         (53.5750, 10.1300, []),
    "Tonndorf":        (53.5850, 10.1300, []),
    "Rahlstedt":       (53.6000, 10.1550, []),
    "Lurup":           (53.5900, 9.8800, []),
    "Osdorf":          (53.5700, 9.8550, []),
    "Blankenese":      (53.5600, 9.8000, ["S"]),
    "Finkenwerder":    (53.5350, 9.8700, []),
    "Veddel":          (53.5220, 10.0300, ["S"]),
    "Wilhelmsburg":    (53.4950, 10.0050, ["S"]),
    "Harburg":         (53.4600, 9.9850, ["S"]),
    "Bergedorf":       (53.4880, 10.2150, ["S"]),
    "Poppenbüttel":    (53.6600, 10.0800, ["S"]),
    "Wellingsbüttel":  (53.6450, 10.0800, ["S"]),
    "Sasel":           (53.6550, 10.1100, []),
    "Volksdorf":       (53.6500, 10.1650, ["U1"]),
    "Heimfeld":        (53.4650, 9.9600, ["S"]),
    "Eißendorf":       (53.4580, 9.9550, []),
    "Wilstorf":        (53.4520, 9.9850, ["S"]),
    "Neugraben-Fischbek": (53.4750, 9.8500, ["S"]),
    "Hausbruch":       (53.4700, 9.8800, []),
    "Marmstorf":       (53.4400, 9.9700, []),
    "Rönneburg":       (53.4450, 10.0050, []),
    "Kirchdorf":       (53.4850, 10.0150, []),
    "Spadenland":      (53.4900, 10.0800, []),
    "Moorfleet":       (53.5050, 10.0900, []),
    "Billbrook":       (53.5300, 10.0850, ["S"]),
    "Billwerder":      (53.5100, 10.1300, ["S"]),
    "Lohbrügge":       (53.5000, 10.2050, []),
    "Neuallermöhe":    (53.4850, 10.1550, ["S"]),
    "Allermöhe":       (53.4800, 10.1300, ["S"]),
    "Iserbrook":       (53.5750, 9.8350, ["S"]),
    "Sülldorf":        (53.5800, 9.8000, ["S"]),
    "Rissen":          (53.5800, 9.7600, ["S"]),
    "Nienstedten":     (53.5550, 9.8450, []),
    "Hummelsbüttel":   (53.6450, 10.0450, []),
    "Bergstedt":       (53.6700, 10.1300, []),
    "Ohlstedt":        (53.6950, 10.1350, ["U1"]),
    "Duvenstedt":      (53.7050, 10.1050, []),
    "Kleiner Grasbrook": (53.5300, 9.9950, ["S"]),
    "Gut Moor":        (53.4800, 10.0350, []),
    "Neuland":         (53.4720, 10.0450, []),
}

# Häufige andere Schreibweisen / Viertelnamen
ALIASES = {
    "schanze": "Sternschanze", "schanzenviertel": "Sternschanze",
    "karoviertel": "St. Pauli", "karolinenviertel": "St. Pauli",
    "barmbek": "Barmbek-Nord", "barmbeck": "Barmbek-Nord",
    "hoheluft": "Hoheluft-Ost", "altona": "Altona-Altstadt",
    "grindel": "Rotherbaum", "univiertel": "Rotherbaum", "dammtor": "Rotherbaum",
    "sankt pauli": "St. Pauli", "sankt georg": "St. Georg",
    "stgeorg": "St. Georg", "stpauli": "St. Pauli",
    "hafencity": "HafenCity", "farmsen": "Farmsen-Berne", "berne": "Farmsen-Berne",
    "neugraben": "Neugraben-Fischbek", "fischbek": "Neugraben-Fischbek",
    "steindamm": "St. Georg", "lange reihe": "St. Georg", "hauptbahnhof": "St. Georg",
    "jungfernstieg": "Neustadt", "uhlandstrasse": "Hohenfelde",
}


def _norm(s: str) -> str:
    s = s.lower()
    for a, b in (("ä", "ae"), ("ö", "oe"), ("ü", "ue"), ("ß", "ss")):
        s = s.replace(a, b)
    return re.sub(r"[^a-z]", "", s)


_LOOKUP = {_norm(k): k for k in DISTRICTS} | {_norm(k): v for k, v in ALIASES.items()}
_KEYS = sorted(_LOOKUP, key=len, reverse=True)   # längster Treffer zuerst (Barmbek-Süd vor Barmbek)


def find_district(text: str) -> str | None:
    """'Hamburg Barmbek-Süd' -> 'Barmbek-Süd'; '22769 Altona-Nord' -> 'Altona-Nord'."""
    t = _norm(text or "")
    for k in _KEYS:
        if k and k in t:
            return _LOOKUP[k]
    return None


def km_between(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def locate(district_text: str, office_lat: float, office_lon: float) -> dict:
    """Gibt Stadtteil, ungefähre Koordinaten, Linien und Luftlinie zum Büro zurück."""
    name = find_district(district_text)
    if not name:
        return {"district_norm": None, "lat": None, "lon": None, "lines": [], "distance_km": None}
    lat, lon, lines = DISTRICTS[name]
    return {
        "district_norm": name, "lat": lat, "lon": lon, "lines": lines,
        "distance_km": round(km_between(lat, lon, office_lat, office_lon), 1),
    }
