const { DatabaseSync } = require('node:sqlite')
function day(d = new Date()) {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}
function open(file) {
  const db = new DatabaseSync(file, { timeout: 5000 })
  db.exec(`CREATE TABLE IF NOT EXISTS snapshots(date TEXT, asin TEXT, data TEXT, source TEXT, PRIMARY KEY(date,asin));
    CREATE INDEX IF NOT EXISTS history ON snapshots(asin,date);
    CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT)`)
  const get = (key, fallback) =>
    JSON.parse(
      db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value ??
        JSON.stringify(fallback),
    )
  const set = (key, value) =>
    db
      .prepare('INSERT OR REPLACE INTO settings VALUES (?,?)')
      .run(key, JSON.stringify(value))
  const seen = (date) =>
    new Set(
      db
        .prepare("SELECT asin FROM snapshots WHERE date=? AND source='采集'")
        .all(date)
        .map((x) => x.asin),
    )
  function save(date, rows, source) {
    const insert = db.prepare(
      `INSERT INTO snapshots VALUES (?,?,?,?) ON CONFLICT(date,asin) DO UPDATE SET data=excluded.data,source=excluded.source WHERE excluded.source='采集' OR snapshots.source!='采集'`,
    )
    db.exec('BEGIN IMMEDIATE')
    try {
      const ids = seen(date)
      let count = 0
      for (const row of rows) {
        if (source === '采集' && ids.size >= 500) break
        if (!/^[A-Z0-9]{10}$/.test(row.asin) || !row.title) continue
        count += insert.run(date, row.asin, JSON.stringify(row), source).changes
        if (source === '采集') ids.add(row.asin)
      }
      db.exec('COMMIT')
      return count
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  function list(date) {
    const query = date
      ? 'WHERE date=?'
      : 'WHERE date=(SELECT MAX(date) FROM snapshots p WHERE p.asin=s.asin)'
    return db
      .prepare(
        'SELECT date,data,source FROM snapshots s ' +
          query +
          ' ORDER BY date DESC,rowid',
      )
      .all(...(date ? [date] : []))
      .map(({ date, data, source }) => ({ ...JSON.parse(data), date, source }))
  }
  const dates = () =>
    db
      .prepare('SELECT DISTINCT date FROM snapshots ORDER BY date DESC')
      .all()
      .map((x) => x.date)
  const history = (asin) =>
    db
      .prepare(
        'SELECT date,data FROM snapshots WHERE asin=? ORDER BY date DESC LIMIT 30',
      )
      .all(asin)
      .map((x) => ({ ...JSON.parse(x.data), date: x.date }))
  function totals() {
    return db
      .prepare(
        "SELECT date,COUNT(*) AS count FROM snapshots WHERE source='采集' GROUP BY date ORDER BY date DESC LIMIT 30",
      )
      .all()
  }
  return { get, set, save, seen, list, dates, history, totals }
}
module.exports = { open, day }
