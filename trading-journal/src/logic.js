// Reine Rechenlogik, läuft in der App und in den Tests
(function (root) {
  // Versteht "1.234,56", "1,234.56", "21500", "1,0845" und "1.0845".
  // Leer -> null, unlesbar -> NaN
  function parseNumber(text) {
    let s = String(text ?? '').replace(/[\s'’€$]/g, '').replace('−', '-');
    if (!s) return null;
    const dot = s.lastIndexOf('.'), comma = s.lastIndexOf(',');
    if (dot >= 0 && comma >= 0) {
      const thousands = dot > comma ? ',' : '.';
      s = s.split(thousands).join('').replace(',', '.');
    } else if (s.split(/[.,]/).length > 2) {
      s = s.replace(/[.,]/g, '');
    } else {
      s = s.replace(',', '.');
    }
    return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
  }

  const rMultiple = (t) => (t.pnl != null && t.risk > 0 ? t.pnl / t.risk : null);

  // Geplantes Chance-Risiko-Verhältnis; null, wenn Stop oder Ziel auf der falschen Seite liegt
  function plannedRR({ direction, entry, stop, target }) {
    if ([entry, stop, target].some((v) => v == null || Number.isNaN(v))) return null;
    const sign = direction === 'short' ? -1 : 1;
    const risk = (entry - stop) * sign, reward = (target - entry) * sign;
    return risk > 0 && reward > 0 ? reward / risk : null;
  }

  const sortKey = (t) => `${t.date} ${t.time || '00:00'} ${t.createdAt || ''}`;
  const chronological = (trades) => [...trades].sort((a, b) => (sortKey(a) < sortKey(b) ? -1 : 1));

  function stats(trades) {
    const closed = chronological(trades.filter((t) => t.pnl != null));
    const wins = closed.filter((t) => t.pnl > 0), losses = closed.filter((t) => t.pnl < 0);
    const sum = (l) => l.reduce((a, t) => a + t.pnl, 0);
    const rs = closed.map(rMultiple).filter((r) => r != null);
    let total = 0, peak = 0, maxDrawdown = 0;
    const curve = closed.map((t) => {
      total += t.pnl;
      peak = Math.max(peak, total);
      maxDrawdown = Math.max(maxDrawdown, peak - total);
      return { trade: t, total };
    });
    return {
      count: closed.length, open: trades.length - closed.length, wins: wins.length, losses: losses.length,
      net: total, maxDrawdown, curve,
      winRate: closed.length ? wins.length / closed.length : null,
      profitFactor: losses.length ? sum(wins) / -sum(losses) : null,
      avgR: rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null,
      avgWin: wins.length ? sum(wins) / wins.length : null,
      avgLoss: losses.length ? sum(losses) / losses.length : null,
    };
  }

  function byDay(trades) {
    const days = {};
    for (const t of trades) {
      if (t.pnl == null) continue;
      const d = (days[t.date] ??= { pnl: 0, count: 0 });
      d.pnl += t.pnl;
      d.count++;
    }
    return days;
  }

  const isoDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  function periodStart(period, now = new Date()) {
    const y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
    if (period === 'month') return isoDate(new Date(y, m, 1));
    if (period === 'year') return isoDate(new Date(y, 0, 1));
    if (period === '30' || period === '90') return isoDate(new Date(y, m, d - Number(period) + 1));
    return '';
  }

  function filterTrades(trades, f, now) {
    const from = periodStart(f.period, now);
    const q = (f.query || '').trim().toLowerCase();
    return trades.filter((t) =>
      t.date >= from &&
      (!f.symbol || t.symbol === f.symbol) &&
      (!f.direction || t.direction === f.direction) &&
      (!f.result || (t.pnl == null ? 'open' : t.pnl > 0 ? 'win' : t.pnl < 0 ? 'loss' : 'even') === f.result) &&
      (!q || [t.symbol, t.setup, t.tags, t.emotion, t.notes].join(' ').toLowerCase().includes(q)));
  }

  function toCsv(trades) {
    const cols = [['Datum', 'date'], ['Uhrzeit', 'time'], ['Symbol', 'symbol'], ['Richtung', 'direction'], ['Setup', 'setup'],
      ['Timeframe', 'timeframe'], ['Einstieg', 'entry'], ['Stop', 'stop'], ['Ziel', 'target'], ['Ausstieg', 'exit'], ['Größe', 'size'],
      ['Risiko', 'risk'], ['Ergebnis', 'pnl'], ['R', rMultiple], ['Bewertung', 'rating'], ['Emotion', 'emotion'], ['Tags', 'tags'], ['Notizen', 'notes']];
    const cell = (v) => {
      if (v == null) return '';
      if (typeof v === 'number') return String(v).replace('.', ',');
      if (/^[=+\-@]/.test(v)) v = "'" + v; // Excel soll Text nicht als Formel ausführen
      return /[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
    };
    const rows = chronological(trades).map((t) => cols.map(([, k]) => cell(typeof k === 'function' ? k(t) : t[k])).join(';'));
    return '\uFEFF' + [cols.map((c) => c[0]).join(';'), ...rows].join('\r\n') + '\r\n';
  }

  const api = { parseNumber, rMultiple, plannedRR, chronological, stats, byDay, isoDate, filterTrades, toCsv };
  if (typeof module !== 'undefined') module.exports = api;
  else root.logic = api;
})(this);
