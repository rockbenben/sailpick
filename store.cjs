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
    CREATE TABLE IF NOT EXISTS topics(slug TEXT PRIMARY KEY, visited TEXT); CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT)`)
  const get = (key, fallback) =>
    JSON.parse(
      db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value ??
        JSON.stringify(fallback),
    )
  const set = (key, value) =>
    db
      .prepare('INSERT OR REPLACE INTO settings VALUES (?,?)')
      .run(key, JSON.stringify(value))
  const known = db.prepare('SELECT 1 FROM snapshots WHERE asin=? LIMIT 1')
  const fresh = (asin) => !known.get(asin)
  const seen = (date, source = '采集') =>
    new Set(
      db
        .prepare(
          'SELECT asin FROM snapshots s WHERE date=? AND source=? AND NOT EXISTS(SELECT 1 FROM snapshots p WHERE p.asin=s.asin AND p.date<s.date)',
        )
        .all(date, source)
        .map((x) => x.asin),
    )
  function save(date, rows, source) {
    const insert = db.prepare(
      `INSERT INTO snapshots VALUES (?,?,?,?) ON CONFLICT(date,asin) DO UPDATE SET data=excluded.data,source=excluded.source WHERE snapshots.source='导入' AND excluded.source='导入'`,
    )
    db.exec('BEGIN IMMEDIATE')
    try {
      const collect = source !== '导入'
      const ids = seen(date, source)
      let count = 0
      for (const row of rows) {
        if (collect && ids.size >= 500) break
        if (!/^[A-Z0-9]{10}$/.test(row.asin) || !row.title) continue
        if (collect && !fresh(row.asin)) continue
        count += insert.run(date, row.asin, JSON.stringify(row), source).changes
        if (collect) ids.add(row.asin)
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
        "SELECT date,COUNT(*) AS count FROM snapshots s WHERE source='采集' AND NOT EXISTS(SELECT 1 FROM snapshots p WHERE p.asin=s.asin AND p.date<s.date) GROUP BY date ORDER BY date DESC LIMIT 30",
      )
      .all()
  }
  function addTopics(slugs) {
    const insert = db.prepare('INSERT OR IGNORE INTO topics(slug) VALUES(?)')
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const slug of slugs) insert.run(slug)
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  const queue = (date) =>
    db
      .prepare(
        "SELECT slug FROM topics WHERE visited IS NULL OR visited<=date(?, '-30 days') ORDER BY visited,rowid LIMIT 160",
      )
      .all(date)
  const visited = (slug, date) =>
    db.prepare('UPDATE topics SET visited=? WHERE slug=?').run(date, slug)
  const stats = () =>
    db.prepare('SELECT COUNT(DISTINCT asin) AS total FROM snapshots').get()
      .total
  const extras = () =>
    db
      .prepare(
        "SELECT date,data,source FROM snapshots WHERE source='追加采集' ORDER BY date DESC,rowid",
      )
      .all()
      .map(({ date, data, source }) => ({ ...JSON.parse(data), date, source }))
  const extraCount = () =>
    db
      .prepare(
        "SELECT COUNT(*) AS total FROM snapshots WHERE source='追加采集'",
      )
      .get().total
  return {
    get,
    set,
    save,
    seen,
    list,
    dates,
    history,
    totals,
    fresh,
    addTopics,
    queue,
    visited,
    stats,
    extras,
    extraCount,
  }
}
module.exports = { open, day }
