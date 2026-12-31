const { test } = require('node:test')
const assert = require('node:assert/strict')
const { open, day } = require('./store.cjs')
const { daily, due, stopDaily } = require('./daily.cjs')
const { parseGuide, guide } = require('./guide.cjs')
const { slugs } = require('./topics.cjs')
test('目录仅接收本站选品页并跨日轮换，目录更新不会清空访问历史', () => {
  const db = open(':memory:')
  const urls = slugs(
    [
      'table-lamps',
      'table-lamps',
      'air-fryers',
      'redirect',
      'products/bad',
      'user?x=1',
    ]
      .map((s) => '<loc>https://www.bestreviews.guide/' + s + '</loc>')
      .join('') + '<loc>https://example.com/outside</loc>',
  )
  assert.deepEqual(urls, ['table-lamps', 'air-fryers'])
  db.addTopics(urls)
  db.visited(urls[0], '2026-12-31')
  db.addTopics(urls)
  assert.deepEqual(
    db.queue('2027-01-01').map((x) => x.slug),
    ['air-fryers'],
  )
  assert.equal(db.queue('2027-02-01').length, 2)
})
test('500 条历史采集和导入均被拦截，日目标只计算 500 个从未入库的 ASIN', async () => {
  const db = open(':memory:')
  const id = (n) => 'B' + String(n).padStart(9, '0')
  const products = Array.from({ length: 500 }, (_, i) => ({
    asin: id(i),
    title: 'Product ' + i,
  }))
  db.save('2000-01-01', products, '采集')
  db.save('2000-01-02', [{ asin: id(500), title: 'Imported' }], '导入')
  db.addTopics(['duplicate', 'fresh'])
  db.set('catalogue', Date.now())
  const html = Array.from({ length: 505 }, (_, i) => card(id(i + 500))).join('')
  await daily(db, new AbortController().signal, () => {}, {
    pause: async () => {},
    download: async (url) =>
      new Response(url.endsWith('/duplicate') ? card(id(10)) : html),
  })
  const added = db.seen(day())
  assert.equal(added.size, 500)
  assert.equal(added.intersection(db.seen('2000-01-01')).size, 0)
  assert.ok(!added.has(id(500)))
  assert.equal(db.stats(), 1001)
  assert.equal(db.get('daily').skipped, 2)
})
const origin = 'https://www.bestreviews.guide'
const encode = (x) => Buffer.from(x).toString('base64url')
function card(id, options = {}, link = id) {
  const ref = new URL(origin + '/redirect')
  ref.search = new URLSearchParams({
    url: encode('https://www.amazon.com/dp/' + link),
    productId: id,
    source: 'amazon',
    product_data: encode(
      JSON.stringify({ ratingScore: 4.2, numberOfReviews: 0 }),
    ),
  })
  const item = {
    '@type': 'Product',
    name: 'Item ' + id,
    offers: {
      url: ref.href,
      price: 21.95,
      priceCurrency: 'USD',
      priceValidUntil: '2099-01-01',
      availability: 'https://schema.org/InStock',
      ...options,
    },
  }
  return (
    '<script type="application/ld+json">' + JSON.stringify(item) + '</script>'
  )
}
test('公开报价需要匹配的美国站链接、在售美元价格和未过期日期', () => {
  const html =
    card('B123456789') +
    card('B123456789') +
    card('B111111111', { price: 0 }) +
    card('B222222222', { priceValidUntil: '2020-01-01' }) +
    card('B333333333', { priceCurrency: 'EUR' }) +
    card('B444444444', {}, 'B555555555') +
    card('B666666666', { availability: 'OutOfStock' })
  const rows = parseGuide(html, origin, '测试', day())
  assert.deepEqual(
    rows.map((x) => x.asin),
    ['B123456789'],
  )
  assert.equal(rows[0].reviews, 0)
  assert.equal(rows[0].price, 21.95)
})
test('受限停止并从断点恢复，保留已采数据，自动补采受时间约束', async () => {
  const db = open(':memory:')
  db.addTopics(['air-fryers', 'robotic-vacuums'])
  db.set('catalogue', Date.now())
  const now = new Date()
  db.set('hour', '00:00')
  assert.ok(due(db, now))
  let calls = 0
  const config = {
    pause: async () => {},
    download: async () =>
      ++calls === 1
        ? new Response(card('B123456789'))
        : new Response('', { status: 429 }),
  }
  await assert.rejects(
    daily(db, new AbortController().signal, () => {}, config),
    /429/,
  )
  assert.equal(db.seen(day()).size, 1)
  assert.equal(db.get('daily').scanned, 1)
  assert.equal(due(db, now), false)
  db.set('daily', { ...db.get('daily'), next: 0 })
  assert.ok(due(db, now))
  let resumed
  await assert.rejects(
    daily(db, new AbortController().signal, () => {}, {
      download: async (url) => {
        resumed = url
        return new Response('', { status: 403 })
      },
    }),
    /403/,
  )
  assert.match(resumed, /robotic-vacuums$/)
  db.set('daily', { date: day(), attempts: 4, next: 0 })
  assert.equal(due(db, now), false)
  const tomorrow = new Date(now)
  tomorrow.setDate(now.getDate() + 1)
  assert.ok(due(db, tomorrow))
})
test('同日自动补足 500 个不同 ASIN 后停止请求', async () => {
  const seen = new Set(Array.from({ length: 499 }, (_, i) => String(i)))
  let saved
  await guide({
    seen,
    download: async () => new Response(card('B123456789') + card('B222222222')),
    onPage: (rows) => (saved = rows),
  })
  assert.equal(saved.length, 1)
  assert.equal(seen.size, 500)
})

test('缺失、不合法的报价有效期不得冒充已核实报价', () => {
  const html =
    card('B100000001', { priceValidUntil: undefined }) +
    card('B100000002', { priceValidUntil: null }) +
    card('B100000003', { priceValidUntil: '2027-02-30' }) +
    card('B100000004', { priceValidUntil: 'unknown' }) +
    card('B100000005', { priceValidUntil: '2026-12-31' })
  assert.deepEqual(
    parseGuide(html, origin, '测试', '2026-12-31').map((x) => x.asin),
    ['B100000005'],
  )
})
test('暂时失败和空响应不被当作已访问，下一轮可重试', async () => {
  const db = open(':memory:')
  db.addTopics(['temporarily-unavailable', 'valid', 'empty'])
  db.set('catalogue', Date.now())
  await daily(db, new AbortController().signal, () => {}, {
    pause: async () => {},
    download: async (url) =>
      url.endsWith('/valid')
        ? new Response(card('B100000006'))
        : url.endsWith('/empty')
          ? new Response('')
          : new Response('', { status: 503 }),
  })
  assert.deepEqual(
    db.queue(day()).map((x) => x.slug),
    ['temporarily-unavailable', 'empty'],
  )
  assert.equal(db.seen(day()).size, 1)
  assert.equal(db.get('daily').scanned, 3)
  await daily(db, new AbortController().signal, () => {}, {
    pause: async () => {},
    download: async () => new Response(card('B100000007')),
  })
  assert.equal(db.seen(day()).size, 2)
  assert.equal(db.queue(day()).length, 0)
})
test('未运行自动任务时手动停止直采也能暂停当天自动补采', () => {
  const db = open(':memory:')
  db.set('hour', '00:00')
  assert.ok(due(db))
  stopDaily(db)
  assert.equal(due(db), false)
  assert.equal(db.get('daily').attempts, 0)
  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  assert.ok(due(db, tomorrow))
})
test('正常退出取消在途任务不会变成当天手动停止', async () => {
  const db = open(':memory:')
  db.addTopics(['a-page'])
  db.set('catalogue', Date.now())
  const controller = new AbortController()
  await assert.rejects(
    daily(db, controller.signal, () => {}, {
      download: async () => {
        controller.abort('app-quit')
        return new Response('')
      },
    }),
  )
  assert.equal(db.get('daily').stopped, false)
})
