// Prop-Firm-Simulation: spielt eine Evaluation tausendfach mit Zufallsfolgen durch
(function (root) {
  const POINT = 2; // 1 MNQ = 2 $ pro Punkt, 1 NQ = 10 MNQ

  // Beispielwerte einer typischen 50k-Eval; jede Firma hat eigene Regeln
  const DEFAULTS = {
    target: 3000, drawdown: 2000, ddType: 'eod', lock: 'yes', dailyLoss: null, consistency: 50, minDays: 2, maxMicros: 50, price: 50,
    winRate: 45, avgWin: 1.5, avgLoss: 1, stop: 20, fee: 1.5, perDay: 2, maxDays: 40,
  };

  function random(seed) { // mulberry32: fester Startwert, damit gleiche Eingaben gleiche Ergebnisse liefern
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const perMicro = (c) => ({ win: c.avgWin * c.stop * POINT - c.fee, loss: c.avgLoss * c.stop * POINT + c.fee });
  // Erwartungswert pro Trade in R, nach Gebühren
  function expectancy(c) {
    const { win, loss } = perMicro(c), p = c.winRate / 100;
    return (p * win - (1 - p) * loss) / (c.stop * POINT);
  }

  // Größte Kontraktzahl, deren Verlust den Spielraum nicht aufbraucht (Berühren der Grenze zählt als gerissen)
  const fits = (room, loss) => Math.max(0, Math.ceil(room / loss - 1e-9) - 1);

  function attempt(c, micros, rnd) {
    const { win, loss } = perMicro(c), p = c.winRate / 100;
    let profit = 0, peak = 0, floor = -c.drawdown, best = 0;
    const trail = () => {
      const f = peak - c.drawdown;
      floor = Math.max(floor, c.lock === 'yes' ? Math.min(0, f) : f);
    };
    for (let day = 1; day <= c.maxDays; day++) {
      let today = 0;
      for (let k = 0; k < c.perDay; k++) {
        let n = Math.min(micros, fits(profit - floor, loss));
        if (n < 1) return { result: 'bust', days: day };
        if (c.dailyLoss) n = Math.min(n, fits(c.dailyLoss + today, loss));
        if (n < 1) break; // Tageslimit erreicht: Schluss für heute
        const r = rnd() < p ? n * win : -n * loss;
        profit += r;
        today += r;
        if (c.ddType === 'intraday' && profit > peak) { peak = profit; trail(); }
        if (profit >= c.target && (!c.consistency || Math.max(best, today) <= (c.consistency / 100) * profit)) {
          const days = Math.max(day, c.minDays || 0);
          return { result: days <= c.maxDays ? 'pass' : 'timeout', days };
        }
      }
      best = Math.max(best, today);
      if (c.ddType === 'eod' && profit > peak) { peak = profit; trail(); }
    }
    return { result: 'timeout', days: c.maxDays };
  }

  function simulate(c, micros, runs = 5000) {
    const rnd = random(12345), days = [];
    let bust = 0;
    for (let i = 0; i < runs; i++) {
      const a = attempt(c, micros, rnd);
      if (a.result === 'pass') days.push(a.days);
      else if (a.result === 'bust') bust++;
    }
    days.sort((a, b) => a - b);
    const pass = days.length / runs;
    return { micros, risk: micros * perMicro(c).loss, pass, bust: bust / runs, timeout: 1 - pass - bust / runs, days: days.length ? days[days.length >> 1] : null };
  }

  function sweep(c, runs) {
    const max = Math.min(c.maxMicros, fits(c.drawdown, perMicro(c).loss));
    const sizes = new Set();
    for (let i = 1; i <= 24 && max >= 1; i++) sizes.add(Math.max(1, Math.round((max * i) / 24)));
    if (max >= 1) sizes.add(1);
    const rows = [...sizes].sort((a, b) => a - b).map((n) => simulate(c, n, runs));
    const top = Math.max(0, ...rows.map((r) => r.pass));
    // Unterschiede bis 1 Prozentpunkt sind Zufallsrauschen: dann lieber das kleinere Risiko
    return { rows, best: top > 0 ? rows.find((r) => r.pass >= top - 0.01) : null };
  }

  // Eigene Werte aus dem Journal, nur aus abgeschlossenen Trades mit eingetragenem Risiko
  function fromTrades(trades) {
    const rs = trades.filter((t) => t.pnl != null && t.risk > 0).map((t) => t.pnl / t.risk);
    const w = rs.filter((r) => r > 0), l = rs.filter((r) => r <= 0);
    const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    const avgLoss = l.length ? -mean(l) : 0;
    if (!w.length || avgLoss <= 0) return { count: rs.length, values: null };
    const round = (x) => Math.round(x * 100) / 100;
    // Journal-Ergebnisse sind netto, Gebühren wären sonst doppelt drin
    return { count: rs.length, values: { winRate: round((w.length / rs.length) * 100), avgWin: round(mean(w)), avgLoss: Math.max(0.01, round(avgLoss)), fee: 0 } };
  }

  const api = { DEFAULTS, expectancy, simulate, sweep, fromTrades };
  if (typeof module !== 'undefined') module.exports = api;
  else root.prop = api;
})(this);
