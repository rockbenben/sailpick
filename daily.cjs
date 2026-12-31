const { guide, pages } = require('./guide.cjs')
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
    position:
      old.date === date && old.position < pages.length ? old.position : 0,
    next: Date.now() + 90 * 60000,
  }
  db.set('daily', run)
  try {
    await guide({
      ...options,
      date,
      seen: db.seen(date),
      signal,
      start: run.position,
      onPage: (rows, message, next) => {
        db.save(date, rows, '采集')
        run.position = next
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
