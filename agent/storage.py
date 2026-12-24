"""Speicher als JSON-Datei (data/listings.json).

JSON statt Datenbank, damit GitHub die Datei gut speichern und anzeigen kann.
Merkt sich, welche Inserate schon gesehen und schon per Mail gemeldet wurden.
"""
from __future__ import annotations

import json
import os
from dataclasses import fields

from .models import Listing

_FIELDS = {f.name for f in fields(Listing)}


class Storage:
    def __init__(self, path: str = "data/listings.json"):
        self.path = path
        self.data: dict[str, dict] = {}
        if os.path.exists(path):
            with open(path, encoding="utf-8") as fh:
                self.data = json.load(fh)

    def is_new(self, l: Listing) -> bool:
        return l.id not in self.data

    def add(self, l: Listing) -> None:
        self.data[l.id] = {**l.to_dict(), "notified": False}

    def pending(self) -> list[Listing]:
        """Gespeichert, aber noch nicht per Mail/Telegram gemeldet."""
        return [self._to_listing(d) for d in self.data.values() if not d.get("notified")]

    def mark_notified(self, listings: list[Listing]) -> None:
        for l in listings:
            if l.id in self.data:
                self.data[l.id]["notified"] = True

    def all(self) -> list[dict]:
        return sorted(self.data.values(), key=lambda d: d["found_at"], reverse=True)

    def save(self) -> None:
        os.makedirs(os.path.dirname(self.path) or ".", exist_ok=True)
        tmp = self.path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(self.data, fh, ensure_ascii=False, indent=1, sort_keys=True)
        os.replace(tmp, self.path)

    @staticmethod
    def _to_listing(d: dict) -> Listing:
        return Listing(**{k: v for k, v in d.items() if k in _FIELDS})
