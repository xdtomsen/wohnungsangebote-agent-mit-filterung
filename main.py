"""WG-Such-Agent: Portale durchsuchen -> filtern & bewerten -> Webseite bauen -> (optional) Mail.

Start:
    python main.py                 # einmal laufen (so läuft es auch auf GitHub)
    python main.py --loop          # alle N Minuten auf dem eigenen PC
    python main.py --test-email    # Test-Mail mit Beispieldaten schicken
Danach site/index.html im Browser öffnen.
"""
from __future__ import annotations

import argparse
import logging
import os
import time

import yaml

from agent.filters import matches
from agent.models import Listing
from agent.notify import notify
from agent.scrapers import build_scrapers
from agent.storage import Storage
from agent.webpage import build_page

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("agent")


def load_dotenv(path: str = ".env") -> None:
    """Liest KEY=VALUE-Zeilen aus .env (nur für den eigenen PC; auf GitHub: Secrets)."""
    if not os.path.exists(path):
        return
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def run_once(cfg: dict, storage: Storage) -> None:
    new_count = 0
    for scraper in build_scrapers(cfg["sites"]):
        for listing in scraper.scrape():
            ok, reason = matches(listing, cfg["filters"])
            if not ok:
                log.debug("Verworfen (%s): %s", reason, listing.title)
                continue
            if storage.is_new(listing):
                storage.add(listing)
                new_count += 1
    log.info("%d neue passende Inserate", new_count)

    # Benachrichtigen: auch Treffer, deren Meldung beim letzten Mal fehlschlug
    pending = storage.pending()
    notify_cfg = cfg.get("notify", {})
    if notify_cfg.get("email", {}).get("only_matching"):
        from agent.filters import evaluate
        ok = [l for l in pending if evaluate(l.to_dict(), cfg.get("preferences", {}), cfg["office"])["move_in_ok"]]
        storage.mark_notified([l for l in pending if l not in ok])   # Rest nicht per Mail melden
        pending = ok
    if pending:
        try:
            notify(pending, notify_cfg)
            storage.mark_notified(pending)
        except Exception as e:
            log.error("Benachrichtigung fehlgeschlagen, nächster Versuch beim nächsten Lauf: %s", e)

    storage.save()
    path = build_page(storage.all(), cfg, cfg.get("page", {}).get("output_dir", "site"))
    log.info("Webseite aktualisiert: %s", path)


def send_test_email(cfg: dict) -> None:
    sample = [Listing(source="test", url="https://example.com/inserat/123",
                      title="Beispiel: Helle 3-Zimmer-Wohnung mit Balkon",
                      price=980, size_m2=72.5, rooms=3, district="Südstadt",
                      features=["balkon", "ebk"])]
    email_cfg = {**cfg.get("notify", {}).get("email", {}), "enabled": True}
    notify(sample, {"email": email_cfg})


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", default="config.yaml")
    ap.add_argument("--loop", action="store_true")
    ap.add_argument("--test-email", action="store_true")
    args = ap.parse_args()

    load_dotenv()
    with open(args.config, encoding="utf-8") as fh:
        cfg = yaml.safe_load(fh)

    if args.test_email:
        send_test_email(cfg)
        return

    storage = Storage(cfg.get("database", "data/listings.json"))
    while True:
        try:
            run_once(cfg, storage)
        except Exception:
            log.exception("Unerwarteter Fehler im Lauf")
            if not args.loop:
                raise
        if not args.loop:
            break
        minutes = cfg.get("interval_minutes", 15)
        log.info("Warte %d Minuten ...", minutes)
        time.sleep(minutes * 60)


if __name__ == "__main__":
    main()
