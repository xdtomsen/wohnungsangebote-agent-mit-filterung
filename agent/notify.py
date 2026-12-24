"""Benachrichtigungen: Konsole, E-Mail (SMTP) und optional Telegram."""
from __future__ import annotations

import html
import logging
import os
import smtplib
import ssl
from email.message import EmailMessage

import requests

from .models import Listing

log = logging.getLogger(__name__)


# ---------------------------------------------------------------- E-Mail
def _fmt(v, unit=""):
    if v is None:
        return "?"
    s = f"{v:,.2f}".rstrip("0").rstrip(".").replace(",", "X").replace(".", ",").replace("X", ".")
    return f"{s}{unit}"


def build_email_bodies(listings: list[Listing]) -> tuple[str, str]:
    """Erzeugt Text- und HTML-Version der Ergebnis-Mail."""
    text_lines = [f"{len(listings)} neue passende Wohnung(en) gefunden:\n"]
    rows = []
    for l in listings:
        text_lines.append(
            f"- {l.title}\n  {_fmt(l.price, ' €')} | {_fmt(l.size_m2, ' m²')} | "
            f"{_fmt(l.rooms, ' Zi.')} | {l.district} | {_fmt(l.price_per_m2, ' €/m²')}\n"
            f"  Merkmale: {', '.join(l.features) or '-'}\n  Link: {l.url}\n"
        )
        e = html.escape
        rows.append(f"""
        <tr>
          <td style="padding:8px;border-bottom:1px solid #ddd">
            <a href="{e(l.url)}" style="font-weight:bold;color:#1a56db">{e(l.title or 'Inserat')}</a><br>
            <small style="color:#666">{e(l.source)} · {e(l.district)}</small>
          </td>
          <td style="padding:8px;border-bottom:1px solid #ddd;white-space:nowrap">{_fmt(l.price, ' €')}</td>
          <td style="padding:8px;border-bottom:1px solid #ddd;white-space:nowrap">{_fmt(l.size_m2, ' m²')}</td>
          <td style="padding:8px;border-bottom:1px solid #ddd">{_fmt(l.rooms)}</td>
          <td style="padding:8px;border-bottom:1px solid #ddd;white-space:nowrap">{_fmt(l.price_per_m2, ' €/m²')}</td>
          <td style="padding:8px;border-bottom:1px solid #ddd">{e(', '.join(l.features) or '-')}</td>
          <td style="padding:8px;border-bottom:1px solid #ddd"><a href="{e(l.url)}">Zum Inserat →</a></td>
        </tr>""")

    html_body = f"""<html><body style="font-family:Arial,sans-serif">
      <h2>🏠 {len(listings)} neue passende Wohnung(en)</h2>
      <table style="border-collapse:collapse;font-size:14px">
        <tr style="background:#f3f4f6;text-align:left">
          <th style="padding:8px">Inserat</th><th style="padding:8px">Miete</th>
          <th style="padding:8px">Fläche</th><th style="padding:8px">Zi.</th>
          <th style="padding:8px">€/m²</th><th style="padding:8px">Merkmale</th><th></th>
        </tr>{''.join(rows)}
      </table>
      <p style="color:#888;font-size:12px">Gesendet von deinem Wohnungs-Agenten.</p>
    </body></html>"""
    return "\n".join(text_lines), html_body


def send_email(listings: list[Listing], cfg: dict) -> None:
    """Schickt EINE Mail mit allen neuen Treffern. Wirft bei Fehlern eine Exception."""
    user = os.environ.get("SMTP_USER")
    password = os.environ.get("SMTP_PASSWORD")
    host = cfg.get("smtp_host", "smtp.gmail.com")
    port = int(cfg.get("smtp_port", 465))
    recipients = cfg.get("to") or os.environ.get("EMAIL_TO", "")
    if isinstance(recipients, str):
        recipients = [r.strip() for r in recipients.split(",") if r.strip()]
    if not recipients:
        raise ValueError("notify.email.to ist leer – an wen soll die Mail gehen?")

    msg = EmailMessage()
    msg["Subject"] = f"{cfg.get('subject_prefix', '[Wohnungs-Agent]')} {len(listings)} neue Wohnung(en)"
    msg["From"] = cfg.get("from") or user
    msg["To"] = ", ".join(recipients)
    text_body, html_body = build_email_bodies(listings)
    msg.set_content(text_body)
    msg.add_alternative(html_body, subtype="html")

    security = cfg.get("security", "ssl")   # ssl (Port 465) | starttls (Port 587) | none (nur Tests)
    if security == "ssl":
        server = smtplib.SMTP_SSL(host, port, context=ssl.create_default_context(), timeout=30)
    else:
        server = smtplib.SMTP(host, port, timeout=30)
        if security == "starttls":
            server.starttls(context=ssl.create_default_context())
    with server:
        if user and password:
            server.login(user, password)
        server.send_message(msg)
    log.info("E-Mail an %s gesendet (%d Treffer)", ", ".join(recipients), len(listings))


# ---------------------------------------------------------------- Telegram
def send_telegram(listings: list[Listing], cfg: dict) -> None:
    token = os.environ.get("TELEGRAM_BOT_TOKEN")
    chat_id = cfg.get("chat_id")
    if not token or not chat_id:
        log.warning("Telegram aktiviert, aber TELEGRAM_BOT_TOKEN/chat_id fehlt")
        return
    for l in listings:
        requests.post(f"https://api.telegram.org/bot{token}/sendMessage",
                      data={"chat_id": chat_id, "text": l.short()}, timeout=10)


# ---------------------------------------------------------------- Einstieg
def notify(listings: list[Listing], cfg: dict) -> None:
    for l in listings:
        print("NEU:", l.short())
    email_cfg = cfg.get("email", {})
    enabled = email_cfg.get("enabled")
    if enabled == "auto":  # nur senden, wenn Zugangsdaten + Empfänger vorhanden sind
        enabled = all(os.environ.get(k) for k in ("SMTP_USER", "SMTP_PASSWORD", "EMAIL_TO"))
    if enabled:
        send_email(listings, email_cfg)
    if cfg.get("telegram", {}).get("enabled"):
        send_telegram(listings, cfg["telegram"])
