const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Store } = require('../src/store');
const L = require('../src/logic');

const png = () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'journal-'));
const shots = (s) => fs.readdirSync(s.shotDir);

test('Trade mit Screenshot überlebt Neustart, Bearbeiten und Löschen räumen Dateien auf', () => {
  const dir = tmp();
  const s = new Store(dir);
  const a = s.saveTrade({ symbol: 'DAX', date: '2026-01-02', screenshots: [png(), png()] });
  assert.equal(shots(s).length, 2);
  const again = new Store(dir);
  assert.deepEqual(again.data.trades, [a]);
  const b = again.saveTrade({ ...a, screenshots: [a.screenshots[1], png()] });
  assert.equal(b.id, a.id);
  assert.equal(b.createdAt, a.createdAt);
  assert.deepEqual(shots(again).sort(), [...b.screenshots].sort());
  again.deleteTrade(a.id);
  assert.equal(shots(again).length, 0);
  assert.equal(new Store(dir).data.trades.length, 0);
});

test('fehlgeschlagenes Speichern lässt nichts zurück', () => {
  const s = new Store(tmp());
  assert.throws(() => s.saveTrade({ screenshots: [png(), new Uint8Array([1, 2, 3])] }), /PNG/);
  assert.equal(shots(s).length, 0);
  assert.equal(s.data.trades.length, 0);
  assert.throws(() => s.shotPath('../journal.json'));
});

test('kaputte Datei wird nicht überschrieben', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'journal.json'), '{kaputt');
  assert.throws(() => new Store(dir));
  assert.equal(fs.readFileSync(path.join(dir, 'journal.json'), 'utf8'), '{kaputt');
});

test('Backup lässt sich als Datenordner öffnen', () => {
  const s = new Store(tmp());
  const t = s.saveTrade({ symbol: 'X', screenshots: [png()] });
  const b = new Store(s.backup(tmp()));
  assert.deepEqual(b.data.trades, [t]);
  assert.ok(fs.existsSync(b.shotPath(t.screenshots[0])));
});

test('Zahlen lesen', () => {
  for (const [i, o] of [['1.234,56', 1234.56], ['1,234.56', 1234.56], ['1,0845', 1.0845], ['1.0845', 1.0845], ['-50', -50], ['−50', -50], ['1.234.567', 1234567], ['', null]]) assert.equal(L.parseNumber(i), o, i);
  assert.ok(Number.isNaN(L.parseNumber('abc')));
  assert.ok(Number.isNaN(L.parseNumber('5-3')));
});

test('Statistik', () => {
  const t = (date, pnl, risk) => ({ date, pnl, risk });
  const s = L.stats([t('2026-01-03', -50, 100), t('2026-01-01', 200, 100), t('2026-01-02', -100, 100), t('2026-01-04', null), t('2026-01-05', 0)]);
  assert.equal(s.net, 50);
  assert.equal(s.count, 4);
  assert.equal(s.open, 1);
  assert.equal(s.winRate, 0.25);
  assert.equal(s.maxDrawdown, 150);
  assert.equal(s.profitFactor, 200 / 150);
  assert.ok(Math.abs(s.avgR - 0.5 / 3) < 1e-9);
  assert.equal(L.plannedRR({ direction: 'long', entry: 100, stop: 90, target: 120 }), 2);
  assert.equal(L.plannedRR({ direction: 'short', entry: 100, stop: 110, target: 70 }), 3);
  assert.equal(L.plannedRR({ direction: 'short', entry: 100, stop: 90, target: 120 }), null);
});

test('Filter und CSV', () => {
  const now = new Date(2026, 2, 10);
  const list = [{ date: '2026-03-01', symbol: 'A', direction: 'long', pnl: 1.5, notes: 'x;"y"' }, { date: '2026-02-28', symbol: 'B', direction: 'short', pnl: null, notes: '=1+1' }];
  assert.equal(L.filterTrades(list, { period: 'month' }, now).length, 1);
  assert.equal(L.filterTrades(list, { period: '30' }, now).length, 2);
  assert.equal(L.filterTrades(list, { result: 'open' }, now)[0].symbol, 'B');
  const csv = L.toCsv(list);
  assert.match(csv, /"x;""y"""/);
  assert.match(csv, /'=1\+1/);
  assert.match(csv, /;1,5;/);
});
