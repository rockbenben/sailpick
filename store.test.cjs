const test = require('node:test')
const assert = require('node:assert/strict')
const { open } = require('./store.cjs')
test('每日最多保存 500 个不同的采集 ASIN，导入独立计数，跨日保留历史', () => {
  const db = open(':memory:')
  const rows = Array.from({ length: 520 }, (_, i) => ({
    asin: String(i).padStart(10, '0'),
    title: '商品 ' + i,
    price: i,
  }))
  db.save('2026-12-30', rows.slice(0, 250), '采集')
  db.save('2026-12-30', rows, '采集')
  assert.equal(db.list().length, 500)
  db.save('2026-12-30', rows, '导入')
  assert.equal(db.seen('2026-12-30').size, 500)
  assert.equal(db.list().length, 520)
  db.save('2026-12-31', [{ ...rows[0], price: 20 }], '采集')
  assert.equal(db.seen('2026-12-31').size, 1)
  assert.equal(db.list()[0].price, 20)
  assert.deepEqual(
    db.history(rows[0].asin).map((x) => x.price),
    [20, 0],
  )
})
