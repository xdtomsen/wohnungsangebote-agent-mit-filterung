// Speichert alles in einem Ordner: journal.json + screenshots/
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const SHOT_NAME = /^[0-9a-f-]{36}\.(png|jpg|webp|gif)$/;
const MAX_SHOT_BYTES = 50 * 1024 * 1024;

function imageExtension(buf) {
  if (buf.subarray(0, 4).toString('hex') === '89504e47') return 'png';
  if (buf.subarray(0, 3).toString('hex') === 'ffd8ff') return 'jpg';
  if (buf.subarray(0, 4).toString('latin1') === 'GIF8') return 'gif';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}

class Store {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'journal.json');
    this.shotDir = path.join(dir, 'screenshots');
    fs.mkdirSync(this.shotDir, { recursive: true });
    if (fs.existsSync(this.file)) {
      // Ist die Datei kaputt, wirft das hier. Sie wird dann nicht überschrieben.
      this.data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (!Array.isArray(this.data.trades)) throw new Error('journal.json enthält keine Trades-Liste');
      this.data.settings ??= { currency: 'EUR' };
    } else {
      this.data = { version: 1, settings: { currency: 'EUR' }, trades: [] };
    }
  }

  // Erst vollständig in eine Nebendatei schreiben, dann austauschen:
  // Ein Absturz mitten im Speichern kann das Journal so nicht zerstören.
  commit(next) {
    const tmp = this.file + '.tmp';
    const fd = fs.openSync(tmp, 'w');
    try {
      fs.writeFileSync(fd, JSON.stringify(next, null, 2));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    if (fs.existsSync(this.file)) fs.copyFileSync(this.file, this.file + '.bak');
    fs.renameSync(tmp, this.file);
    this.data = next;
  }

  shotPath(name) {
    if (!SHOT_NAME.test(name)) throw new Error('Ungültiger Screenshot-Name');
    return path.join(this.shotDir, name);
  }

  dropShots(names) {
    for (const n of names) fs.rmSync(this.shotPath(n), { force: true });
  }

  // trade.screenshots: Liste aus vorhandenen Dateinamen und neuen Bildern (Uint8Array), in Anzeigereihenfolge
  saveTrade(trade) {
    const old = this.data.trades.find((t) => t.id === trade.id);
    if (trade.id && !old) throw new Error('Trade nicht gefunden');
    const oldShots = old ? old.screenshots : [];
    const written = [];
    try {
      const screenshots = trade.screenshots.map((s) => {
        if (typeof s === 'string') {
          if (!oldShots.includes(s)) throw new Error('Unbekannter Screenshot');
          return s;
        }
        const buf = Buffer.from(s);
        const ext = imageExtension(buf);
        if (!ext) throw new Error('Nur PNG, JPG, WebP oder GIF möglich');
        if (buf.length > MAX_SHOT_BYTES) throw new Error('Screenshot ist größer als 50 MB');
        const name = `${randomUUID()}.${ext}`;
        written.push(name);
        fs.writeFileSync(this.shotPath(name), buf);
        return name;
      });
      const now = new Date().toISOString();
      const saved = { ...trade, id: old ? old.id : randomUUID(), screenshots, createdAt: old ? old.createdAt : now, updatedAt: now };
      const trades = old ? this.data.trades.map((t) => (t === old ? saved : t)) : [...this.data.trades, saved];
      this.commit({ ...this.data, trades });
      this.dropShots(oldShots.filter((n) => !screenshots.includes(n)));
      return saved;
    } catch (e) {
      if (!this.data.trades.some((t) => t.screenshots.some((n) => written.includes(n)))) this.dropShots(written);
      throw e;
    }
  }

  deleteTrade(id) {
    const t = this.data.trades.find((x) => x.id === id);
    if (!t) return;
    this.commit({ ...this.data, trades: this.data.trades.filter((x) => x !== t) });
    this.dropShots(t.screenshots);
  }

  setCurrency(currency) {
    if (!/^[A-Z]{3}$/.test(currency)) throw new Error('Ungültige Währung');
    this.commit({ ...this.data, settings: { ...this.data.settings, currency } });
  }

  setProp(values) {
    const prop = Object.fromEntries(Object.entries(values).filter(([, v]) => v === null || ['number', 'string'].includes(typeof v)));
    this.commit({ ...this.data, settings: { ...this.data.settings, prop } });
  }

  backup(parent) {
    const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
    const dest = path.join(parent, `Trading-Journal-Backup-${stamp}`);
    fs.mkdirSync(dest); // schlägt fehl, statt ein vorhandenes Backup zu überschreiben
    fs.writeFileSync(path.join(dest, 'journal.json'), JSON.stringify(this.data, null, 2));
    fs.cpSync(this.shotDir, path.join(dest, 'screenshots'), { recursive: true });
    return dest;
  }
}

module.exports = { Store };
