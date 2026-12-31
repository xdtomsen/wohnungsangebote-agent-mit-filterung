/* global logic, journal */
const { parseNumber, rMultiple, plannedRR, chronological, stats, byDay, isoDate, filterTrades } = logic;
const $ = (s) => document.querySelector(s);

let data;                                   // { settings, trades }
let page = 'overview';                      // overview | trades | calendar | data | trade
let view = 'table';                         // table | gallery
let month = isoDate(new Date()).slice(0, 7);
const filter = { period: '', symbol: '', direction: '', result: '', query: '' };
let edit = null;                            // geöffneter Trade: { id, fields, shots, dirty, back }

// ---------- Helfer ----------
// Text wird immer als Textknoten eingesetzt, nie als HTML.
function build(el, props, kids) {
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter((c) => c != null && c !== false));
  return el;
}
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (tag !== 'select') return build(el, props, kids);
  const { value, ...rest } = props; // value greift erst, wenn die Optionen da sind
  build(el, rest, kids).value = value ?? '';
  return el;
}
const s = (tag, props, ...kids) => build(document.createElementNS('http://www.w3.org/2000/svg', tag), props, kids);

const fmt = (n, d = 2) => new Intl.NumberFormat('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);
const money = (n, sign = true) => new Intl.NumberFormat('de-DE', { style: 'currency', currency: data.settings.currency, signDisplay: sign ? 'exceptZero' : 'auto' }).format(n);
const fmtR = (r) => (r == null ? '–' : `${r > 0 ? '+' : ''}${fmt(r)} R`);
const fmtDate = (d) => d.split('-').reverse().join('.');
const tone = (n) => (n > 0 ? 'win' : n < 0 ? 'loss' : '');
const tagList = (t) => (t.tags || '').split(',').map((x) => x.trim()).filter(Boolean);
// Gleicher Name -> immer gleiche Farbe
const tint = (name) => `t${([...name].reduce((a, c) => Math.imul(a ^ c.codePointAt(0), 16777619) >>> 0, 2166136261) >>> 13) % 8}`;
const tag = (name) => name && h('span', { class: `chip ${tint(name)}` }, name);
const ICONS = ['📈', '📉', '🚀', '🎯', '💎', '🔥', '⚡', '🏆', '🧠', '🐂', '🐻', '🥇', '🛢️', '₿', '💶', '💵', '🇩🇪', '🇺🇸', '🧊', '🤦', '⚠️', '⭐'];
const iconOf = (t) => t.icon || (t.direction === 'short' ? '📉' : '📈');
const dirChip = (d) => h('span', { class: `chip ${d}` }, d === 'short' ? 'Short' : 'Long');
const shotUrl = (x) => (typeof x === 'string' ? `shot://img/${x}` : x.url);
const cleanError = (e) => String(e.message || e).replace(/^Error invoking remote method '[^']*': (Error: )?/, '');

let toastTimer;
function toast(text) {
  $('#toast').textContent = text;
  $('#toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 4000);
}
async function attempt(fn) {
  try { return await fn(); } catch (e) { toast(`Fehler: ${cleanError(e)}`); return undefined; }
}
async function reload() { data = await journal.load(); }

// ---------- Navigation ----------
function closeEditor() {
  if (!edit) return true;
  if (edit.dirty && !confirm('Änderungen an diesem Trade verwerfen?')) return false;
  edit.shots.forEach((x) => x.url && URL.revokeObjectURL(x.url));
  edit = null;
  return true;
}
function go(p) {
  if (!closeEditor()) return false;
  page = p;
  render();
  $('#main').scrollTop = 0;
  return true;
}
const EMPTY = { symbol: '', icon: '', direction: 'long', setup: '', timeframe: '', emotion: '', tags: '', notes: '', time: '', entry: null, stop: null, target: null, exit: null, size: null, risk: null, pnl: null, rating: null };
function openTrade(trade, preset) {
  const back = edit ? edit.back : page;
  if (!closeEditor()) return false;
  const now = new Date();
  const t = trade || { ...EMPTY, date: isoDate(now), time: now.toTimeString().slice(0, 5), ...preset };
  const fields = {};
  for (const k of [...Object.keys(EMPTY), 'date']) fields[k] = typeof t[k] === 'number' ? String(t[k]).replace('.', ',') : t[k] ?? '';
  edit = { id: trade?.id, fields, shots: [...(trade?.screenshots || [])], dirty: false, back };
  page = 'trade';
  render();
  $('#main').scrollTop = 0;
  if (!trade) $('.title').focus();
  return true;
}

function render() {
  $('#tooltip').hidden = true;
  renderSidebar();
  $('#main').replaceChildren(...{ overview, trades: tradesPage, calendar, data: dataPage, trade: tradePage }[page]());
}
function renderSidebar() {
  const item = (icon, label, on, click) => h('button', { class: on && 'on', 'aria-current': on ? 'page' : null, onclick: click },
    h('span', { class: 'ico', 'aria-hidden': 'true' }, icon), h('span', {}, label));
  const recent = chronological(data.trades).reverse().slice(0, 8);
  $('#sidebar').replaceChildren(
    h('div', { class: 'brand' }, 'Trading Journal'),
    item('✏️', 'Neuer Trade', page === 'trade' && !edit.id, () => openTrade()),
    item('📊', 'Übersicht', page === 'overview', () => go('overview')),
    item('📒', 'Trades', page === 'trades', () => go('trades')),
    item('🗓️', 'Kalender', page === 'calendar', () => go('calendar')),
    item('💾', 'Daten & Backup', page === 'data', () => go('data')),
    ...(recent.length ? [h('h2', {}, 'Zuletzt')] : []),
    ...recent.map((t) => item(iconOf(t), `${t.symbol} · ${fmtDate(t.date)}`, edit?.id === t.id, () => openTrade(t))));
}

// ---------- Filter ----------
function filterBar(update, ...left) {
  const set = (k) => (e) => { filter[k] = e.target.value; update(); };
  const sel = (k, label, opts) => h('select', { 'aria-label': label, value: filter[k], onchange: set(k) }, opts.map(([v, l]) => h('option', { value: v }, l)));
  const symbols = [...new Set(data.trades.map((t) => t.symbol))].sort();
  if (!symbols.includes(filter.symbol)) filter.symbol = '';
  return h('div', { class: 'bar' }, left, left.length > 0 && h('span', { class: 'grow' }),
    page !== 'calendar' && sel('period', 'Zeitraum', [['', 'Gesamter Zeitraum'], ['month', 'Dieser Monat'], ['30', 'Letzte 30 Tage'], ['90', 'Letzte 90 Tage'], ['year', 'Dieses Jahr']]),
    sel('symbol', 'Symbol', [['', 'Alle Symbole'], ...symbols.map((x) => [x, x])]),
    sel('direction', 'Richtung', [['', 'Long & Short'], ['long', 'Long'], ['short', 'Short']]),
    sel('result', 'Ergebnis', [['', 'Alle Ergebnisse'], ['win', 'Gewinn'], ['loss', 'Verlust'], ['even', 'Break-even'], ['open', 'Offen']]),
    h('input', { type: 'search', placeholder: 'Suchen …', 'aria-label': 'Suchen', value: filter.query, oninput: set('query') }));
}
const pageIcon = (icon) => h('div', { class: 'icon', 'aria-hidden': 'true' }, icon);
// Baut Titel + Filterleiste einmal und zeichnet beim Filtern nur den Inhalt neu (der Suchtext behält den Fokus).
function filteredPage(icon, title, content, ...left) {
  const body = h('div');
  const update = () => body.replaceChildren(...content(filterTrades(data.trades, page === 'calendar' ? { ...filter, period: '' } : filter), update));
  const bar = filterBar(update, ...left);
  update();
  return [h('div', { class: 'band' }), h('div', { class: 'page' }, pageIcon(icon), h('h1', {}, title), bar, body)];
}
function emptyState() {
  return data.trades.length
    ? h('div', { class: 'empty' }, 'Kein Trade passt zu diesen Filtern.')
    : h('div', { class: 'empty' }, 'Noch keine Trades. Leg den ersten an oder füge einfach einen Screenshot ein.', h('br'),
      h('button', { class: 'primary', onclick: () => openTrade() }, 'Neuer Trade'));
}

// ---------- Übersicht ----------
function overview() {
  return filteredPage('📊', 'Übersicht', (list) => {
    if (!list.length) return [emptyState()];
    const st = stats(list);
    const stat = (k, v, sub, cls = '') => h('div', { class: 'stat' }, h('div', { class: 'k' }, k), h('div', { class: `v ${cls}` }, v), h('div', { class: 's' }, sub));
    const groups = {};
    for (const t of list) (groups[t.setup || 'Ohne Setup'] ??= []).push(t);
    const setups = Object.entries(groups).map(([name, l]) => ({ name, ...stats(l) })).filter((g) => g.count).sort((a, b) => b.net - a.net);
    return [
      h('div', { class: 'stats' },
        stat('Ergebnis', money(st.net), `${st.count} abgeschlossen, ${st.open} offen`, tone(st.net)),
        stat('Trefferquote', st.winRate == null ? '–' : `${fmt(st.winRate * 100, 0)} %`, `${st.wins} Gewinne, ${st.losses} Verluste`),
        stat('Profitfaktor', st.profitFactor == null ? '–' : fmt(st.profitFactor), 'Gewinne ÷ Verluste'),
        stat('Ø R', fmtR(st.avgR), 'nur Trades mit Risiko'),
        stat('Ø Gewinn / Verlust', st.avgWin == null ? '–' : money(st.avgWin), st.avgLoss == null ? 'keine Verluste' : money(st.avgLoss)),
        stat('Max. Drawdown', money(st.maxDrawdown ? -st.maxDrawdown : 0), 'größter Rückgang vom Hoch')),
      ...(st.count ? [h('h3', {}, 'Kapitalkurve'), equityChart(st.curve)] : []),
      ...(setups.length ? [h('h3', {}, 'Ergebnis je Setup'), h('div', { class: 'scroll' }, h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'Setup'), ['Trades', 'Trefferquote', 'Ø R', 'Ergebnis'].map((x) => h('th', { class: 'num' }, x)))),
        h('tbody', {}, setups.map((g) => h('tr', {}, h('td', {}, tag(g.name)), h('td', { class: 'num' }, String(g.count)),
          h('td', { class: 'num' }, `${fmt(g.winRate * 100, 0)} %`), h('td', { class: 'num' }, fmtR(g.avgR)), h('td', { class: 'num' }, pill(g.net)))))))] : []),
    ];
  });
}

function niceTicks(min, max) {
  const raw = (max - min || 1) / 4, pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((x) => x >= raw);
  const ticks = [];
  for (let i = Math.floor(min / step); i <= Math.ceil(max / step); i++) ticks.push(i * step);
  return ticks;
}
function equityChart(curve) {
  const W = 960, H = 260, L = 78, R = 14, T = 12, B = 28;
  const pts = [{ total: 0 }, ...curve];
  const totals = pts.map((p) => p.total);
  const ticks = niceTicks(Math.min(...totals), Math.max(...totals));
  const lo = ticks[0], hi = ticks[ticks.length - 1];
  const x = (i) => L + (i / (pts.length - 1)) * (W - L - R);
  const y = (v) => T + ((hi - v) / (hi - lo)) * (H - T - B);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.total).toFixed(1)}`).join('');
  const digits = ticks[1] - ticks[0] < 1 ? 2 : 0;
  const cross = s('line', { class: 'cross', y1: T, y2: H - B, visibility: 'hidden' });
  const dot = s('circle', { class: 'dot', r: 5, visibility: 'hidden' });
  const svg = s('svg', { class: 'chart', viewBox: `0 0 ${W} ${H}`, role: 'img', tabindex: '0',
    'aria-label': `Kapitalkurve über ${curve.length} Trades, Endstand ${money(totals.at(-1))}. Mit den Pfeiltasten durchgehen.` },
  ticks.map((v) => [s('line', { class: v === 0 ? 'grid zero' : 'grid', x1: L, x2: W - R, y1: y(v), y2: y(v) }),
    s('text', { x: L - 10, y: y(v) + 4, 'text-anchor': 'end' }, fmt(v, digits))]),
  s('text', { x: L, y: H - 6 }, fmtDate(curve[0].trade.date)),
  curve.length > 1 && s('text', { x: W - R, y: H - 6, 'text-anchor': 'end' }, fmtDate(curve.at(-1).trade.date)),
  s('defs', {}, s('linearGradient', { id: 'fade', x1: 0, y1: 0, x2: 0, y2: 1 }, s('stop', { offset: 0, 'stop-opacity': 0.28 }), s('stop', { offset: 1, 'stop-opacity': 0.03 }))),
  s('path', { class: 'area', d: `${line}L${x(pts.length - 1)},${y(0)}L${x(0)},${y(0)}Z` }),
  s('path', { class: 'linep', pathLength: 1, d: line }), cross, dot);
  let at = pts.length - 1;
  const show = (i) => {
    at = Math.max(1, Math.min(pts.length - 1, i));
    const p = pts[at], box = svg.getBoundingClientRect(), k = box.width / W;
    cross.setAttribute('x1', x(at)); cross.setAttribute('x2', x(at));
    dot.setAttribute('cx', x(at)); dot.setAttribute('cy', y(p.total));
    cross.setAttribute('visibility', 'visible'); dot.setAttribute('visibility', 'visible');
    const tip = $('#tooltip');
    tip.replaceChildren(h('b', {}, money(p.total)), h('span', { class: 'muted' }, `${fmtDate(p.trade.date)} · ${p.trade.symbol} ${money(p.trade.pnl)}`));
    tip.hidden = false;
    const px = box.left + x(at) * k;
    tip.style.left = `${px + 14 + tip.offsetWidth > innerWidth ? px - tip.offsetWidth - 14 : px + 14}px`;
    tip.style.top = `${Math.max(8, box.top + y(p.total) * k - tip.offsetHeight - 8)}px`;
  };
  const hide = () => { $('#tooltip').hidden = true; cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); };
  svg.addEventListener('pointermove', (e) => {
    const box = svg.getBoundingClientRect();
    show(Math.round((((e.clientX - box.left) / box.width) * W - L) / (W - L - R) * (pts.length - 1)));
  });
  svg.addEventListener('pointerleave', hide);
  svg.addEventListener('blur', hide);
  svg.addEventListener('focus', () => svg.matches(':focus-visible') && show(at));
  svg.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); show(at + (e.key === 'ArrowLeft' ? -1 : 1)); }
  });
  return svg;
}

// ---------- Trades ----------
function tradesPage() {
  const tab = (v, label) => h('button', { class: `tab ${view === v ? 'on' : ''}`, 'aria-pressed': String(view === v), onclick: () => { view = v; render(); } }, label);
  return filteredPage('📒', 'Trades', (list) => {
    if (!list.length) return [emptyState()];
    const rows = chronological(list).reverse();
    return [view === 'table' ? table(rows) : gallery(rows)];
  }, tab('table', 'Tabelle'), tab('gallery', 'Galerie'));
}
const pill = (n) => h('span', { class: `pill ${tone(n)}` }, money(n));
const result = (t) => (t.pnl == null ? h('span', { class: 'pill' }, 'Offen') : pill(t.pnl));
function table(rows) {
  return h('div', { class: 'scroll' }, h('table', {},
    h('thead', {}, h('tr', {}, ['Symbol', 'Datum', 'Richtung', 'Setup', 'Emotion', 'Tags', 'Bilder'].map((x) => h('th', {}, x)), h('th', { class: 'num' }, 'R'), h('th', { class: 'num' }, 'Ergebnis'))),
    h('tbody', {}, rows.map((t) => h('tr', { class: 'link', onclick: () => openTrade(t) },
      h('td', {}, `${iconOf(t)} `, h('button', { class: 'open' }, t.symbol)), h('td', {}, fmtDate(t.date)), h('td', {}, dirChip(t.direction)),
      h('td', {}, tag(t.setup)), h('td', {}, tag(t.emotion)), h('td', {}, tagList(t).map(tag)),
      h('td', { class: 'muted' }, t.screenshots.length ? String(t.screenshots.length) : ''),
      h('td', { class: 'num' }, fmtR(rMultiple(t))), h('td', { class: 'num' }, result(t)))))));
}
function gallery(rows) {
  return h('div', { class: 'gallery' }, rows.map((t) => h('button', { class: 'card', onclick: () => openTrade(t) },
    h('span', { class: 'cover' }, t.screenshots[0] && h('img', { src: shotUrl(t.screenshots[0]), alt: '', loading: 'lazy' })),
    h('span', { class: 'body' }, h('span', { class: 'row' }, h('strong', {}, `${iconOf(t)} ${t.symbol}`), result(t)),
      h('span', { class: 'row muted' }, h('span', {}, fmtDate(t.date)), dirChip(t.direction))))));
}

// ---------- Kalender ----------
function calendar() {
  return filteredPage('🗓️', 'Kalender', (list, update) => {
    const [y, m] = month.split('-').map(Number);
    const shift = (d) => () => { month = isoDate(new Date(y, m - 1 + d, 1)).slice(0, 7); update(); };
    const days = byDay(list), today = isoDate(new Date());
    const inMonth = list.filter((t) => t.date.startsWith(month));
    const net = stats(inMonth).net;
    const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7, len = new Date(y, m, 0).getDate();
    const cells = [];
    for (let i = 0; i < Math.ceil((lead + len) / 7) * 7; i++) {
      const n = i - lead + 1;
      if (n < 1 || n > len) { cells.push(h('div', { class: 'day out' })); continue; }
      const d = `${month}-${String(n).padStart(2, '0')}`;
      cells.push(h('div', { class: 'day' },
        h('div', { class: 'n' }, h('span', { class: d === today && 'today' }, String(n)), days[d]?.count > 1 && h('span', { class: tone(days[d].pnl) }, money(days[d].pnl))),
        chronological(inMonth.filter((t) => t.date === d)).map((t) => {
          const label = `${t.symbol} ${t.pnl == null ? 'offen' : money(t.pnl)}`;
          return h('button', { class: `ev ${t.pnl > 0 ? 'w' : t.pnl < 0 ? 'l' : ''}`, title: label, onclick: () => openTrade(t) }, label);
        })));
    }
    return [
      h('div', { class: 'calhead' }, h('strong', {}, new Date(y, m - 1, 1).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })),
        h('span', { class: tone(net) }, money(net)), h('span', { class: 'grow' }),
        h('button', { 'aria-label': 'Voriger Monat', onclick: shift(-1) }, '‹'),
        h('button', { onclick: () => { month = today.slice(0, 7); update(); } }, 'Heute'),
        h('button', { 'aria-label': 'Nächster Monat', onclick: shift(1) }, '›')),
      h('div', { class: 'cal' }, ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((w) => h('div', { class: 'wd' }, w)), cells),
    ];
  });
}

// ---------- Trade-Seite ----------
const NUMBERS = { entry: 'Einstieg', stop: 'Stop-Loss', target: 'Ziel', exit: 'Ausstieg', size: 'Positionsgröße', risk: 'Risiko', pnl: 'Ergebnis netto' };
function tradePage() {
  const f = edit.fields, cur = data.settings.currency;
  const calcRR = h('span', { class: 'calc' }), calcR = h('span', { class: 'calc' });
  const recalc = () => {
    const n = Object.fromEntries(Object.keys(NUMBERS).map((k) => [k, parseNumber(f[k])]));
    const rr = plannedRR({ ...n, direction: f.direction }), r = rMultiple(n);
    calcRR.textContent = rr == null ? '–' : `1 : ${fmt(rr)}`;
    if (!f.icon) icon.textContent = iconOf(f);
    calcR.textContent = Number.isFinite(r) ? fmtR(r) : '–';
  };
  const change = (k) => (e) => { f[k] = e.target.value; edit.dirty = true; e.target.classList.remove('bad'); recalc(); };
  const prop = (label, el) => h('label', { class: 'prop' }, h('span', { class: 'k' }, label), el);
  const text = (k, label, ph = 'Leer', extra) => prop(label, h('input', { name: k, value: f[k], placeholder: ph, oninput: change(k), ...extra }));
  const num = (k, ph) => text(k, NUMBERS[k], ph, { inputmode: 'decimal' });
  const pick = (k, label, opts) => prop(label, h('select', { name: k, value: f[k], onchange: change(k) }, opts.map(([v, l]) => h('option', { value: v }, l))));
  const known = (k) => h('datalist', { id: `list-${k}` }, [...new Set(data.trades.map((t) => t[k]).filter(Boolean))].sort().map((v) => h('option', { value: v })));
  const shots = h('div', { id: 'shots' });
  const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', multiple: true, hidden: true, onchange: (e) => { addFiles([...e.target.files]); e.target.value = ''; } });
  const icon = h('button', { class: 'icon', 'aria-label': 'Icon ändern', title: 'Icon ändern', onclick: () => { icons.hidden = !icons.hidden; } }, iconOf(f));
  const icons = h('div', { class: 'icons', hidden: true }, ICONS.map((x) => h('button', { 'aria-label': `Icon ${x}`, onclick: () => {
    f.icon = x; edit.dirty = true; icon.textContent = x; icons.hidden = true;
  } }, x)));
  const cover = h('div', { class: 'band trade-band', id: 'cover' });
  const root = [
    h('div', { class: 'crumbs' }, h('button', { onclick: () => go(edit.back) }, '‹ Zurück'), h('span', { class: 'muted' }, edit.id ? 'Trade' : 'Neuer Trade'), h('span', { class: 'grow' }),
      edit.id && h('button', { class: 'danger', onclick: removeTrade }, 'Löschen'), h('button', { class: 'primary', id: 'save', onclick: save }, 'Speichern')),
    cover,
    h('div', { class: 'page trade' }, icon, icons,
      h('input', { class: 'title', name: 'symbol', value: f.symbol, placeholder: 'Symbol, z. B. DAX', 'aria-label': 'Symbol', list: 'list-symbol', oninput: change('symbol') }),
      h('div', { class: 'props' },
        text('date', 'Datum', '', { type: 'date' }), text('time', 'Uhrzeit', '', { type: 'time' }),
        pick('direction', 'Richtung', [['long', 'Long'], ['short', 'Short']]), text('setup', 'Setup', 'z. B. Breakout', { list: 'list-setup' }),
        text('timeframe', 'Timeframe', 'z. B. M15', { list: 'list-timeframe' }), num('size'),
        num('entry'), num('exit'), num('stop'), num('target'),
        num('risk', `Betrag in ${cur}`), num('pnl', `in ${cur}, leer = offen`),
        h('div', { class: 'prop' }, h('span', { class: 'k' }, 'Geplantes CRV'), calcRR), h('div', { class: 'prop' }, h('span', { class: 'k' }, 'Ergebnis in R'), calcR),
        pick('rating', 'Ausführung', [['', 'Keine Bewertung'], ...[5, 4, 3, 2, 1].map((n) => [String(n), '★'.repeat(n) + '☆'.repeat(5 - n)])]),
        text('emotion', 'Emotion', 'z. B. ruhig, FOMO', { list: 'list-emotion' }), text('tags', 'Tags', 'mit Komma trennen')),
      ['symbol', 'setup', 'timeframe', 'emotion'].map(known),
      h('h3', {}, 'Notizen'),
      h('textarea', { class: 'notes', name: 'notes', 'aria-label': 'Notizen', placeholder: 'Warum bin ich rein? Was lief gut, was mache ich nächstes Mal anders?', value: f.notes, oninput: change('notes') }),
      h('h3', {}, 'Screenshots'), shots,
      h('button', { class: 'drop', onclick: () => file.click() }, 'Screenshot einfügen (⌘V), hierher ziehen oder klicken zum Auswählen'), file),
  ];
  recalc();
  renderShots(shots, cover);
  return root;
}
function renderShots(box = $('#shots'), cover = $('#cover')) {
  cover.replaceChildren(...edit.shots.slice(0, 1).map((x) => h('img', { src: shotUrl(x), alt: '' })));
  box.replaceChildren(...edit.shots.map((x, i) => h('div', { class: 'shot' },
    h('button', { class: 'zoom', 'aria-label': `Screenshot ${i + 1} vergrößern`, onclick: () => zoom(x) }, h('img', { src: shotUrl(x), alt: `Screenshot ${i + 1}` })),
    h('button', { class: 'rm', onclick: () => {
      if (x.url) URL.revokeObjectURL(x.url);
      edit.shots.splice(i, 1); edit.dirty = true; renderShots();
    } }, 'Entfernen'))));
}
function zoom(x) {
  $('#lightbox').replaceChildren(h('img', { src: shotUrl(x), alt: 'Screenshot groß' }));
  $('#lightbox').showModal();
}
async function addFiles(files) {
  const target = edit;
  for (const file of files) {
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) { toast(`${file.name}: nur PNG, JPG, WebP oder GIF möglich`); continue; }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (edit !== target) return; // Trade wurde inzwischen geschlossen
    edit.shots.push({ bytes, url: URL.createObjectURL(file) });
    edit.dirty = true;
  }
  renderShots();
}
let saving = false;
async function save() {
  if (!edit || saving) return;
  const f = edit.fields, trade = { ...f, symbol: f.symbol.trim().toUpperCase(), setup: f.setup.trim(), rating: f.rating ? Number(f.rating) : null };
  const fail = (name, msg) => { const el = $(`[name=${name}]`); el.classList.add('bad'); el.focus(); toast(msg); };
  if (!trade.symbol) return fail('symbol', 'Bitte ein Symbol eintragen.');
  if (!trade.date) return fail('date', 'Bitte ein Datum eintragen.');
  for (const [k, label] of Object.entries(NUMBERS)) {
    trade[k] = parseNumber(f[k]);
    if (Number.isNaN(trade[k])) return fail(k, `${label}: „${f[k]}“ ist keine Zahl.`);
  }
  if (trade.risk < 0) return fail('risk', 'Das Risiko bitte als positiven Betrag eintragen.');
  saving = true;
  $('#main').inert = true; // während des Schreibens keine Eingaben, die sonst verloren gingen
  try {
    const saved = await journal.saveTrade({ ...trade, id: edit.id, screenshots: edit.shots.map((x) => (typeof x === 'string' ? x : x.bytes)) });
    await reload();
    edit.dirty = false;
    const back = edit.back, top = $('#main').scrollTop;
    openTrade(saved);
    edit.back = back;
    $('#main').scrollTop = top;
    toast('Gespeichert');
  } catch (e) {
    toast(`Nicht gespeichert: ${cleanError(e)}`);
  } finally {
    saving = false;
    $('#main').inert = false;
  }
}
async function removeTrade() {
  if (!confirm('Diesen Trade mit allen Screenshots endgültig löschen?')) return;
  await attempt(async () => {
    await journal.deleteTrade(edit.id);
    await reload();
    edit.dirty = false;
    go(edit.back);
    toast('Trade gelöscht');
  });
}

// ---------- Daten ----------
function dataPage() {
  const block = (title, text, ctrl) => h('div', { class: 'block' }, h('div', {}, h('strong', {}, title), h('p', {}, text)), ctrl);
  const button = (label, fn) => h('button', { class: 'plain', onclick: () => attempt(fn) }, label);
  const saved = (p) => p && toast(`Gespeichert: ${p}`);
  return [h('div', { class: 'band' }), h('div', { class: 'page' }, pageIcon('💾'), h('h1', {}, 'Daten & Backup'),
    block('Währung', 'Ändert nur die Anzeige. Beträge werden nicht umgerechnet.', h('select', { class: 'plain', 'aria-label': 'Währung', value: data.settings.currency,
      onchange: (e) => attempt(async () => { await journal.setCurrency(e.target.value); await reload(); }) }, ['EUR', 'USD', 'CHF', 'GBP'].map((c) => h('option', { value: c }, c)))),
    block('Backup', 'Kopiert alle Trades und Screenshots in einen Ordner deiner Wahl.', button('Backup erstellen', async () => saved(await journal.backup()))),
    block('CSV-Export', 'Alle Trades als Tabelle für Excel oder Numbers, ohne Bilder.', button('Exportieren', async () => saved(await journal.exportCsv()))),
    block('Datenordner', 'Alles liegt nur auf diesem Computer.', button('Ordner öffnen', () => journal.openFolder())))];
}

// ---------- Globale Ereignisse ----------
document.addEventListener('paste', (e) => {
  const files = [...e.clipboardData.files].filter((x) => x.type.startsWith('image/'));
  if (!files.length || saving) return;
  e.preventDefault();
  if (!edit && !openTrade()) return;
  addFiles(files);
});
document.addEventListener('dragover', (e) => { e.preventDefault(); $('.trade')?.classList.add('over'); });
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('.trade')?.classList.remove('over'); });
document.addEventListener('drop', (e) => {
  e.preventDefault();
  $('.trade')?.classList.remove('over');
  const files = [...e.dataTransfer.files];
  if (!files.length || saving) return;
  if (!edit && !openTrade()) return;
  addFiles(files);
});
$('#lightbox').addEventListener('click', () => $('#lightbox').close());
window.addEventListener('beforeunload', (e) => { if (edit?.dirty) e.preventDefault(); });
journal.onMenu((action) => {
  if (saving) return;
  if (action === 'new') openTrade();
  if (action === 'save') save();
});
reload().then(render);
