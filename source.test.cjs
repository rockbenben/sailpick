const test = require('node:test')
const assert = require('node:assert/strict')
const { parse, collect } = require('./source.cjs')

const best = `<div id="gridItemRoot">
  <span class="zg-bdg-text">#15</span>
  <div class="zg-grid-general-faceout" id="B088123456">
    <a href="/Mixer/dp/B088123456/ref=zg_bs"><img src="https://m.media-amazon.com/images/I/example.jpg" alt="Mixer"></a>
    <div class="_cDEzb_p13n-sc-css-line-clamp-3_ab">Kitchen &amp; Home Mixer</div>
    <a href="/dp/B088123456/#customerReviews"><i><span class="a-icon-alt">4.3 out of 5 stars</span></i></a>
    <a href="/dp/B088123456/#customerReviews"><span class="a-size-small">9,999</span></a>
    <span class="_cDEzb_p13n-sc-price_3mJ9Z">$1,245.00</span>
  </div>
</div>`

test('best seller cards use the full title, dollar price, rank, and distinct ASIN', () => {
  assert.deepEqual(parse(best + best, '厨房餐饮'), [
    {
      asin: 'B088123456',
      title: 'Kitchen & Home Mixer',
      category: '厨房餐饮',
      image: 'https://m.media-amazon.com/images/I/example.jpg',
      price: 1245,
      rating: 4.3,
      reviews: 9999,
      rank: 15,
    },
  ])
})

test('saved search pages preserve missing values and reject foreign thumbnails', () => {
  const html = `<div data-component-type="s-search-result" data-asin="B012345678">
    <h2>Mini Fan</h2><img class="s-image" src="https://m.media-amazon.com.example.org/images/I/a.jpg">
    <span class="a-price"><span class="a-offscreen">$23.45</span></span>
  </div>`
  assert.deepEqual(parse(html, '风扇'), [
    {
      asin: 'B012345678',
      title: 'Mini Fan',
      category: '风扇',
      image: '',
      price: 23.45,
      rating: null,
      reviews: null,
      rank: null,
    },
  ])
})

test('resume skips stored ASINs and stops at exactly 500 unique products', async (t) => {
  const page =
    best +
    best.replaceAll('B088123456', 'B088123457') +
    best.replaceAll('B088123456', 'B088123458')
  t.mock.method(global, 'fetch', async () => new Response(page))
  const seen = new Set([
    'B088123456',
    ...Array.from({ length: 498 }, (_, i) => String(i).padStart(10, '0')),
  ])
  const received = []
  await collect({
    seen,
    fresh: (asin) => asin !== 'B088123457',
    onPage: (rows) => received.push(...rows),
  })
  assert.deepEqual(
    received.map((row) => row.asin),
    ['B088123458'],
  )
  assert.equal(seen.size, 500)
})

test('verification stops without recording fabricated rows or requesting another page', async (t) => {
  const fetch = t.mock.method(
    global,
    'fetch',
    async () =>
      new Response('<form action="/errors_page/validateCaptcha"></form>'),
  )
  await assert.rejects(
    collect({ seen: new Set(), onPage: assert.fail }),
    /要求验证/,
  )
  assert.equal(fetch.mock.callCount(), 1)
})

test('cancellation and connection errors leave today’s ASIN index unchanged', async (t) => {
  const seen = new Set()
  t.mock.method(global, 'fetch', async () => {
    throw new TypeError('fetch failed')
  })
  await assert.rejects(
    collect({ seen, onPage: assert.fail, signal: AbortSignal.abort() }),
    { name: 'AbortError' },
  )
  await assert.rejects(collect({ seen, onPage: assert.fail }), /无法连接/)
  assert.equal(seen.size, 0)
})

test('direct collection rejects a redirect outside the US site', async () => {
  const response = new Response(
    '<div data-component-type="s-search-result" data-asin="B123456789"><h2>Foreign listing</h2></div>',
  )
  Object.defineProperty(response, 'url', {
    value: 'https://www.amazon.ca/gp/bestsellers/kitchen',
  })
  const seen = new Set()
  await assert.rejects(
    collect({
      seen,
      download: async () => response,
      onPage: () => assert.fail('must not save'),
    }),
    /非美国站/,
  )
  assert.equal(seen.size, 0)
})

test('manual US redirect retains the requested-page checkpoint and actual source URL', async () => {
  const calls = [],
    checkpoints = []
  const seen = new Set(Array.from({ length: 499 }, (_, i) => String(i)))
  let savedUrl
  const original = 'https://www.amazon.com/gp/bestsellers/kitchen'
  const redirected = 'https://www.amazon.com/gp/bestsellers/kitchen/ref=zg'
  await collect({
    seen,
    download: async (url, options) => {
      assert.equal(options.redirect, 'manual')
      calls.push(url)
      return calls.length === 1
        ? new Response(null, { status: 302, headers: { location: redirected } })
        : new Response(best)
    },
    onRequest: (url) => checkpoints.push(url),
    onPage: (rows, message, url) => {
      savedUrl = url
    },
  })
  assert.deepEqual(calls, [original, redirected])
  assert.deepEqual(checkpoints, [original])
  assert.equal(savedUrl, redirected)
  assert.equal(seen.size, 500)
})
test('manual cross-site redirect is blocked before any secondary request', async () => {
  let calls = 0
  await assert.rejects(
    collect({
      seen: new Set(),
      download: async () => {
        calls++
        return new Response(null, {
          status: 302,
          headers: { location: 'https://www.amazon.ca/gp/bestsellers/kitchen' },
        })
      },
      onPage: assert.fail,
    }),
    /非美国站/,
  )
  assert.equal(calls, 1)
})
