const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../src/prop');
const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} statt ${b}`);
// 1 MNQ gewinnt/verliert genau 10 $, kein Vorteil, praktisch unbegrenzt Zeit
const fair = { ...P.DEFAULTS, winRate: 50, avgWin: 1, avgLoss: 1, stop: 5, fee: 0, consistency: null, minDays: 0, maxDays: 100000, lock: 'no' };

test('ohne Vorteil stimmt die Chance mit der Theorie überein', () => {
  near(P.simulate({ ...fair, ddType: 'static' }, 10, 4000).pass, 2000 / 5000, 0.03); // Ruin des Spielers
  near(P.simulate({ ...fair, ddType: 'intraday' }, 10, 4000).pass, Math.exp(-1.5), 0.03); // nachlaufende Grenze
});
test('strengere Regeln senken die Chance, Trefferquote erhöht sie', () => {
  const pass = (o) => P.simulate({ ...P.DEFAULTS, ...o }, 10).pass;
  assert.ok(pass({ ddType: 'static' }) >= pass({ ddType: 'eod' }));
  assert.ok(pass({ ddType: 'eod' }) >= pass({ ddType: 'intraday' }));
  assert.ok(pass({ winRate: 55 }) > pass({ winRate: 45 }));
  assert.ok(pass({ consistency: 20 }) < pass({ consistency: null }));
});
test('sichere Gewinne: Consistency und Mindesttage bestimmen die Dauer', () => {
  const c = { ...fair, winRate: 100, target: 1000, perDay: 1, maxDays: 40 };
  assert.deepEqual([P.simulate(c, 50, 10).pass, P.simulate(c, 50, 10).days], [1, 2]);
  assert.equal(P.simulate({ ...c, consistency: 25 }, 50, 10).days, 4);
  assert.equal(P.simulate({ ...c, minDays: 7 }, 50, 10).days, 7);
  assert.equal(P.simulate({ ...c, minDays: 41 }, 50, 10).pass, 0);
});
test('sichere Verluste reißen das Konto, das Tageslimit streckt nur', () => {
  const c = { ...fair, winRate: 0, perDay: 3, maxDays: 40 };
  assert.equal(P.simulate(c, 50, 10).bust, 1);
  assert.equal(P.simulate({ ...c, dailyLoss: 50, maxDays: 5 }, 50, 10).timeout, 1);
});
test('Sweep beachtet Limits, Journalwerte werden übernommen', () => {
  const { rows, best } = P.sweep(P.DEFAULTS, 500);
  assert.ok(rows.every((r) => r.micros <= 50 && r.risk < 2000) && rows.includes(best));
  assert.equal(P.sweep({ ...P.DEFAULTS, stop: 5000 }, 10).best, null);
  const j = P.fromTrades([{ pnl: 200, risk: 100 }, { pnl: -100, risk: 100 }, { pnl: -50, risk: 100 }, { pnl: 5 }, { pnl: null, risk: 1 }]);
  assert.deepEqual(j, { count: 3, values: { winRate: 33.33, avgWin: 2, avgLoss: 0.75, fee: 0 } });
  assert.equal(P.fromTrades([]).values, null);
});
