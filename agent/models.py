"""Datenmodell für ein Inserat (WG-Zimmer oder Wohnung)."""
from __future__ import annotations

import hashlib
from dataclasses import dataclass, field, asdict
from datetime import datetime, timezone


@dataclass
class Listing:
    source: str                         # z.B. "WG-Gesucht"
    url: str                            # Link zum Inserat
    title: str = ""
    price: float | None = None          # Gesamtmiete in € (bei WGs meist warm)
    size_m2: float | None = None        # Zimmergröße bzw. Wohnfläche
    rooms: float | None = None          # Zimmeranzahl (bei Wohnungen)
    district: str = ""                  # Stadtteil (bewusst ohne Straße/Hausnummer)
    kind: str = ""                      # "wg" | "wohnung"
    wg_size: int | None = None          # Personen in der WG inkl. dir ("3er WG" -> 3)
    available_from: str | None = None   # ISO-Datum "2027-07-01"
    available_to: str | None = None     # ISO-Datum, wenn befristet
    features: list[str] = field(default_factory=list)
    found_at: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat(timespec="seconds"))

    @property
    def id(self) -> str:
        """Stabile ID, damit wir Inserate nicht doppelt melden."""
        return hashlib.sha1(self.url.encode()).hexdigest()[:16]

    @property
    def flatmates(self) -> int | None:
        """Mit wie vielen Personen teilst du Bad und Küche?"""
        return self.wg_size - 1 if self.wg_size else None

    @property
    def price_per_m2(self) -> float | None:
        if self.price and self.size_m2:
            return round(self.price / self.size_m2, 2)
        return None

    def to_dict(self) -> dict:
        d = asdict(self)
        d["id"] = self.id
        d["price_per_m2"] = self.price_per_m2
        return d

    def short(self) -> str:
        wg = f"{self.wg_size}er WG | " if self.wg_size else ""
        ab = f" | ab {self.available_from}" if self.available_from else ""
        return (f"[{self.source}] {self.title} | {wg}{self.price or '?'} € | "
                f"{self.size_m2 or '?'} m² | {self.district}{ab} -> {self.url}")
