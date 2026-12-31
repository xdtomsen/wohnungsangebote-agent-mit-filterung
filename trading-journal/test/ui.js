// Klickt die echte App durch: xvfb-run -a node test/ui.js [Ordner für Bilder]
const { _electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'journal-ui-')), out = process.argv[2] || dir;
  const launch = async () => {
    const app = await _electron.launch({ executablePath: require('electron'), args: [path.join(__dirname, '..'), '--no-sandbox', `--user-data-dir=${dir}/profile`], env: { ...process.env, NODE_OPTIONS: '', JOURNAL_DATA_DIR: dir } });
    const w = await app.firstWindow();
    w.on('pageerror', (e) => { console.error(e); process.exitCode = 1; });
    w.on('console', (m) => { if (m.type() === 'error') { console.error(m.text()); process.exitCode = 1; } });
    w.on('dialog', (d) => d.accept());
    await w.waitForSelector('h1');
    return { app, w };
  };
  let { app, w } = await launch();
  const snap = async (n) => { await w.waitForTimeout(1000); await w.screenshot({ path: path.join(out, `${n}.png`) }); };
  const paste = () => w.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 1200, height: 600 }), g = c.getContext('2d');
    g.fillStyle = '#131722'; g.fillRect(0, 0, 1200, 600);
    for (let i = 0, y = 400; i < 70; i++) { const d = (Math.random() - 0.55) * 40; g.fillStyle = d < 0 ? '#26a69a' : '#ef5350'; g.fillRect(20 + i * 16, Math.min(y, y + d), 10, Math.abs(d) + 3); y += d; }
    const blob = await new Promise((r) => c.toBlob(r)), dt = new DataTransfer();
    dt.items.add(new File([blob], 'chart.png', { type: 'image/png' }));
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  const saved = () => w.waitForFunction(() => document.querySelector('.danger') && !document.querySelector('#main').inert && document.querySelector('#toast').textContent === 'Gespeichert');
  await snap('leer');
  const now = new Date(), ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const list = [['DAX', 'long', 'Breakout', '250,50'], ['EURUSD', 'short', 'Pullback', '-100'], ['NQ', 'long', 'Breakout', '1.180,00'], ['DAX', 'short', 'Range', '-140'], ['GOLD', 'long', 'Pullback', '310'], ['NQ', 'long', '<b>x</b>', '']];
  for (const [i, [symbol, direction, setup, pnl]] of list.entries()) {
    await paste(); // Einfügen außerhalb eines Trades legt einen neuen an
    await w.waitForSelector('.shot');
    await w.fill('[name=symbol]', symbol); await w.fill('[name=date]', `${ym}-0${i + 1}`);
    await w.selectOption('[name=direction]', direction); await w.fill('[name=setup]', setup);
    await w.fill('[name=entry]', '21.500,5'); await w.fill('[name=stop]', direction === 'long' ? '21450,5' : '21550,5'); await w.fill('[name=target]', direction === 'long' ? '21600,5' : '21400,5');
    await w.fill('[name=risk]', '100'); await w.fill('[name=tags]', 'A-Setup, News'); await w.fill('[name=notes]', 'Sauberer Einstieg nach Retest.');
    await w.fill('[name=emotion]', i % 2 ? 'FOMO' : 'ruhig');
    if (i === 2) { await w.click('button.icon'); await w.click('[aria-label="Icon 🚀"]'); }
    if (i === 0) {
      assert.match(await w.innerText('.props'), /1 : 2,00/);
      await w.fill('[name=pnl]', 'abc'); await w.click('#save');
      assert.match(await w.innerText('#toast'), /keine Zahl/);
    }
    await w.fill('[name=pnl]', pnl); await w.click('#save'); await saved();
    if (i === 2) { await w.waitForTimeout(200); await snap('trade'); await w.click('.zoom'); await w.waitForSelector('#lightbox img'); await w.click('#lightbox img'); }
    await w.click('text=Übersicht');
  }
  assert.match(await w.innerText('.stats'), /\+1\.500,50/);
  assert.match(await w.innerText('.stats'), /60 %/);
  await w.waitForTimeout(1000); await w.hover('.chart'); await snap('uebersicht');
  await w.click('#sidebar >> text=Kalender'); await snap('kalender');
  await w.click('#sidebar >> text=Trades'); await snap('tabelle');
  await w.fill('[type=search]', 'gold');
  assert.equal(await w.locator('tbody tr').count(), 1);
  await w.fill('[type=search]', '');
  await w.click('text=Galerie'); await w.waitForTimeout(300);
  assert.ok(await w.evaluate(() => [...document.images].every((i) => i.naturalWidth === 1200)));
  await snap('galerie');
  await w.click('#sidebar >> text=Prop-Rechner'); await w.waitForSelector('.stats');
  assert.equal(await w.locator('input.bad').count(), 0);
  assert.match(await w.innerText('.stats'), /aushältst\n+6\n/);
  await snap('prop');
  await w.locator('.chart').scrollIntoViewIfNeeded(); await w.hover('.chart'); await snap('prop2');
  await w.click('text=Werte aus meinem Journal');
  assert.equal(await w.inputValue('[name=winRate]'), '60');
  await w.fill('[name=stop]', 'x'); await w.waitForSelector('text=bitte eine Zahl');
  await w.fill('[name=stop]', '25'); await w.waitForSelector('.stats');
  await w.waitForTimeout(300);
  await app.close();

  ({ app, w } = await launch()); // Neustart: alles noch da, dann einen löschen
  await w.click('#sidebar >> text=Trades');
  assert.equal(await w.locator('tbody tr').count(), 6);
  await w.click('#sidebar >> text=Prop-Rechner'); assert.equal(await w.inputValue('[name=stop]'), '25');
  await w.click('#sidebar >> text=Trades');
  await w.click('tbody tr >> nth=0'); await w.click('text=Löschen');
  await w.waitForSelector('tbody');
  assert.equal(await w.locator('tbody tr').count(), 5);
  assert.equal(fs.readdirSync(path.join(dir, 'screenshots')).length, 5);
  await w.emulateMedia({ colorScheme: 'dark' }); await w.click('text=Übersicht'); await snap('dunkel');
  await app.close();
  console.log('UI-Test ok');
})().catch((e) => { console.error(e); process.exit(1); });
