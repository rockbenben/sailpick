const test = require('node:test')
const assert = require('node:assert/strict')
const { open } = require('./store.cjs')
test('打包采集写入等待短时数据库锁，保留本页记录', async () => {
  const { Worker } = require('node:worker_threads')
  const { once } = require('node:events')
  const fs = require('node:fs')
  const path = require('node:path')
  fs.mkdirSync('.check', { recursive: true })
  const file = path.resolve(fs.mkdtempSync('.check/lock-'), 'products.db')
  const db = open(file)
  const worker = new Worker(
    `
 const {workerData,parentPort}=require('node:worker_threads')
 const db=new (require('node:sqlite').DatabaseSync)(workerData,{timeout:5000})
 db.exec('BEGIN IMMEDIATE')
 parentPort.postMessage('locked')
 setTimeout(()=>{db.exec('COMMIT');db.close()},250)
 `,
    { eval: true, workerData: file },
  )
  const exit = once(worker, 'exit')
  await once(worker, 'message')
  db.save('2026-12-31', [{ asin: 'B012345678', title: 'Example' }], '采集')
  await exit
  assert.equal(db.seen('2026-12-31').size, 1)
})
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
  assert.equal(db.seen('2026-12-31').size, 0)
  assert.equal(db.history(rows[0].asin).length, 1)
  db.save('2026-12-31', [{ ...rows[0], price: 20 }], '导入')
  assert.equal(db.list()[0].price, 20)
  assert.deepEqual(
    db.history(rows[0].asin).map((x) => x.price),
    [20, 0],
  )
})
