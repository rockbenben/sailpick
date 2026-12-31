const { guide } = require('./guide.cjs')
const { topics } = require('./topics.cjs')
const { day } = require('./store.cjs')
function due(db, now = new Date()) {
  const date = day(now)
  const run = db.get('daily', {})
  return (
    db.get('auto', true) &&
    now.toTimeString().slice(0, 5) >= db.get('hour', '08:00') &&
    (run.date !== date ||
      (!run.stopped && run.attempts < 4 && now.getTime() >= run.next)) &&
    db.seen(date).size < 500
  )
}
async function daily(db, signal, log, options = {}) {
  const date = day()
  const old = db.get('daily', {})
  const run = {
    date,
    attempts: 1 + (old.date === date ? old.attempts : 0),
    skipped: old.date === date ? old.skipped || 0 : 0,
    scanned: old.date === date ? old.scanned || 0 : 0,
    next: Date.now() + 90 * 60000,
  }
  db.set('daily', run)
  try {
    const batch = await topics(db, date, signal, options.download)
    if (!batch.length)
      throw Error('暂无未访问的选品页，本轮停止。已入库 ASIN 不会重复计数。')
    await guide({
      ...options,
      date,
      seen: db.seen(date),
      signal,
      topics: batch,
      fresh: db.fresh,
      onPage: (rows, message, next, slug, skipped) => {
        db.save(date, rows, '采集')
        db.visited(slug, date)
        run.skipped += skipped
        run.scanned++
        db.set('daily', run)
        log(message)
      },
    })
  } finally {
    run.stopped = signal.aborted
    db.set('daily', run)
  }
}
module.exports = { daily, due }
