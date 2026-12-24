"""Scraper: holen Inserate von Webseiten.

- WGGesuchtScraper / KleinanzeigenScraper: speziell für diese Portale.
  Sie lesen die Werte über Textmuster ("3er WG", "01.07.2027", "550 €"),
  damit kleine Layout-Änderungen nicht gleich alles kaputt machen.
- GenericScraper: beliebige Seite über CSS-Selektoren aus der config.yaml.
"""
from __future__ import annotations

import logging
import random
import re
import time
from abc import ABC, abstractmethod
from datetime import date
from urllib.parse import urljoin

import requests
from bs4 import BeautifulSoup

from .hamburg import find_district
from .models import Listing

log = logging.getLogger(__name__)

HEADERS = {
    "User-Agent": ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                   "(KHTML, like Gecko) Chrome/131.0 Safari/537.36"),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "de-DE,de;q=0.9,en;q=0.6",
}

DATE_RE = re.compile(r"(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})\b")
PRICE_RE = re.compile(r"(\d{1,3}(?:\.\d{3})*|\d+)(?:,\d+)?\s*€")
SIZE_RE = re.compile(r"(\d+(?:,\d+)?)\s*m²")
WGSIZE_RE = re.compile(r"\b(\d{1,2})\s*er[\s-]*WG\b", re.I)


def parse_number(text: str | None) -> float | None:
    """'1.234,50 €' -> 1234.5 | '3,5 Zi.' -> 3.5 | '72 m²' -> 72.0"""
    if not text:
        return None
    m = re.search(r"\d[\d.\s]*(?:,\d+)?", text)
    if not m:
        return None
    num = m.group(0).replace(" ", "").replace(".", "").replace(",", ".")
    try:
        return float(num)
    except ValueError:
        return None


def parse_date(m: re.Match) -> str | None:
    d, mo, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
    if y < 100:
        y += 2000
    try:
        return date(y, mo, d).isoformat()
    except ValueError:
        return None


def guess_kind(text: str) -> str:
    """'wg' für Zimmer in geteilten Wohnungen, 'wohnung' für ganze Wohnungen, sonst ''."""
    if re.search(r"\bWG\b|WG-|Wohngemeinschaft|Mitbewohner|Untermiete", text, re.I):
        return "wg"
    if re.search(r"Zimmer\s+(?:zu vermieten\s+)?in\s+(?:meiner|unserer|einer)\b", text, re.I):
        return "wg"
    if re.search(r"Wohnung|Apartment|Appartement|Studio|Loft", text, re.I):
        return "wohnung"
    if re.search(r"Zimmer", text, re.I):
        return "wg"
    return ""


MOVEIN_RE = re.compile(r"(?:ab|zum|frei\s+ab|einzug)\s*(?:dem\s*|den\s*|sofort\s*oder\s*)?(\d{1,2})\.\s*(\d{1,2})(?:\.(\d{4}|\d{2})?|(?![\d,]))",
                       re.I)


def parse_move_in(text: str) -> str | None:
    """'ab 1.7.' / 'zum 01.07.2027' -> ISO-Datum. Ohne Jahr: nächstes passendes Datum in der Zukunft."""
    m = MOVEIN_RE.search(text or "")
    if not m:
        return None
    d, mo = int(m.group(1)), int(m.group(2))
    today = date.today()
    if m.group(3):
        y = int(m.group(3)) + (2000 if len(m.group(3)) == 2 else 0)
    else:
        y = today.year
        try:
            if date(y, mo, d) < today:
                y += 1
        except ValueError:
            return None
    try:
        return date(y, mo, d).isoformat()
    except ValueError:
        return None


STREET_RE = re.compile(r"(stra(ss|ß)e|str\.|weg|damm|allee|ring|platz|chaussee|stieg|twiete|gang|kamp|redder|\d)", re.I)


class BaseScraper(ABC):
    def __init__(self, cfg: dict):
        self.cfg = cfg
        self.name = cfg["name"]
        self.session = requests.Session()
        self.session.headers.update(HEADERS)

    def fetch(self, url: str) -> str:
        resp = self.session.get(url, timeout=25)
        resp.raise_for_status()
        # Ohne charset-Header rät requests ISO-8859-1 -> Umlaute kaputt
        if "charset" not in resp.headers.get("Content-Type", "").lower():
            resp.encoding = resp.apparent_encoding
        return resp.text

    @abstractmethod
    def parse(self, html: str, base_url: str) -> list[Listing]:
        ...

    def scrape(self) -> list[Listing]:
        results: list[Listing] = []
        for n, url in enumerate(self.cfg["urls"]):
            if n:
                time.sleep(random.uniform(3, 7))  # höflich bleiben, Server nicht fluten
            try:
                html = self.fetch(url)
                found = self.parse(html, url)
                log.info("%s: %d Inserate auf %s", self.name, len(found), url)
                if not found:
                    log.warning("%s: keine Inserate erkannt – Seite geändert oder blockiert? (%d Zeichen)",
                                self.name, len(html))
                results.extend(found)
            except Exception as e:  # eine kaputte Seite soll nicht alles stoppen
                log.warning("%s: Fehler bei %s: %s", self.name, url, e)
        return results


# ------------------------------------------------------------------ WG-Gesucht
ICON_RE = re.compile(r"^[a-z_]+$")   # Material-Icon-Namen wie "calendar_today", "location_on"


def _tokens(el) -> list[str]:
    """Textstücke eines Elements ohne Icon-Namen."""
    if el is None:
        return []
    return [t for t in (x.strip() for x in el.stripped_strings) if t and not ICON_RE.match(t)]


class WGGesuchtScraper(BaseScraper):
    """Ergebnisliste von wg-gesucht.de (WG-Zimmer), Kartenlayout ab 2026."""

    def parse(self, html: str, base_url: str) -> list[Listing]:
        soup = BeautifulSoup(html, "html.parser")
        out, seen = [], set()
        for c in soup.select(".offer_list_item"):
            href = c.get("href") if c.name == "a" else None
            if not href:
                a = c.select_one("a[href*='.html']")
                href = a.get("href") if a else None
            if not href or "-in-" not in href:
                continue
            url = urljoin(base_url, href).split("?")[0].split("#")[0]   # Tracking-Parameter weg
            if url in seen:
                continue
            seen.add(url)

            title_el = c.select_one(".card-offer-title")
            title = title_el.get_text(" ", strip=True) if title_el else (c.get("aria-label") or "")

            # z.B. ["8er WG", "Hamburg", "Rahlstedt", "Straße 1"] -> Stadtteil (Straße wird NICHT gespeichert)
            details = _tokens(c.select_one(".card-offer-details-text, .card-details-text"))
            district = ""
            if "Hamburg" in details:
                i = details.index("Hamburg")
                cand = details[i + 1] if i + 1 < len(details) else ""
                # Ist das ein Stadtteil oder eine Straße? Straßen speichern wir nicht.
                if cand and not STREET_RE.search(cand):
                    district = cand
                elif cand and (known := find_district(cand)):
                    district = known          # z.B. "Steindamm" -> "St. Georg"
                else:
                    district = "Hamburg"
            details_text = " | ".join(details)
            wg = WGSIZE_RE.search(details_text)

            price_el = c.select_one(".price-row")
            price_m = PRICE_RE.search(price_el.get_text(" ", strip=True)) if price_el else None
            size_el = c.select_one(".card-offer-property-size") or price_el
            size_m = SIZE_RE.search(size_el.get_text(" ", strip=True)) if size_el else None
            av = c.select_one(".card-offer-availability")
            dates = [d for d in (parse_date(m) for m in DATE_RE.finditer(av.get_text(" ", strip=True)))
                     if d] if av else []

            kind = "wg" if (wg or "/wg-zimmer-" in url) else guess_kind(title + " " + details_text)
            out.append(Listing(
                source=self.name, url=url, title=title,
                price=parse_number(price_m.group(0)) if price_m else None,
                size_m2=parse_number(size_m.group(0)) if size_m else None,
                district=district, kind=kind,
                wg_size=int(wg.group(1)) if wg else None,
                available_from=dates[0] if dates else None,
                available_to=dates[1] if len(dates) > 1 else None,
            ))
        return out


# ------------------------------------------------------------------ Kleinanzeigen
class KleinanzeigenScraper(BaseScraper):
    """Ergebnisliste von kleinanzeigen.de (Kategorie 'Auf Zeit & WG'), Layout ab 2026."""

    def parse(self, html: str, base_url: str) -> list[Listing]:
        soup = BeautifulSoup(html, "html.parser")
        out = []
        for art in soup.select("article[data-adid], article.aditem"):
            href = art.get("data-href") or (art.select_one("a[href*='/s-anzeige/']") or {}).get("href")
            if not href:
                continue
            title_el = art.select_one("h3 a, h2 a, a.ellipsis")
            title = title_el.get_text(" ", strip=True) if title_el else ""

            texts = [p.get_text(" ", strip=True) for p in art.find_all(["p", "span"])]
            loc = next((t for t in texts if re.match(r"^\d{5}\s+\S", t)), "")
            district = re.sub(r"^\d{5}\s*", "", loc).strip()          # "20357 Sternschanze" -> "Sternschanze"
            price_txt = next((t for t in texts if re.match(r"^[\d.]+(?:,\d+)?\s*€", t)), "")
            size_txt = next((t for t in texts if SIZE_RE.search(t)), "")
            desc = max((t for t in texts if len(t) > 60), key=len, default="")

            wg = WGSIZE_RE.search(f"{title} {desc}")
            size_m = SIZE_RE.search(size_txt)
            out.append(Listing(
                source=self.name, url=urljoin("https://www.kleinanzeigen.de", href).split("?")[0], title=title,
                price=parse_number(price_txt) if price_txt else None,
                size_m2=parse_number(size_m.group(0)) if size_m else None,
                district=district, kind=guess_kind(f"{title} {desc}"),
                wg_size=int(wg.group(1)) if wg else None,
                available_from=parse_move_in(f"{title} {desc}"),
            ))
        return out


# ------------------------------------------------------------------ Generisch
class GenericScraper(BaseScraper):
    """Liest Inserate anhand von CSS-Selektoren aus der Config."""

    def parse(self, html: str, base_url: str) -> list[Listing]:
        sel = self.cfg["selectors"]
        soup = BeautifulSoup(html, "html.parser")
        listings = []

        def text(node, key):
            if key not in sel:
                return None
            el = node.select_one(sel[key])
            return el.get_text(" ", strip=True) if el else None

        for item in soup.select(sel["item"]):
            link_el = item.select_one(sel["link"])
            if not link_el or not link_el.get("href"):
                continue
            full_text = item.get_text(" ", strip=True)
            wg = WGSIZE_RE.search(full_text)
            dates = [d for d in (parse_date(m) for m in DATE_RE.finditer(full_text)) if d]
            listings.append(Listing(
                source=self.name,
                url=urljoin(base_url, link_el["href"]),
                title=text(item, "title") or "",
                price=parse_number(text(item, "price")),
                size_m2=parse_number(text(item, "size")),
                rooms=parse_number(text(item, "rooms")),
                district=text(item, "district") or "",
                kind=guess_kind(full_text),
                wg_size=int(wg.group(1)) if wg else None,
                available_from=dates[0] if dates else None,
                features=[f for f in self.cfg.get("feature_keywords", []) if f in full_text.lower()],
            ))
        return listings


SCRAPER_TYPES = {
    "wggesucht": WGGesuchtScraper,
    "kleinanzeigen": KleinanzeigenScraper,
    "generic": GenericScraper,
}


def build_scrapers(site_cfgs: list[dict]) -> list[BaseScraper]:
    return [SCRAPER_TYPES[c.get("type", "generic")](c) for c in site_cfgs if c.get("enabled", True)]
