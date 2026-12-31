const { pages } = require('./guide.cjs')
const host = 'https://www.bestreviews.guide/'
function slugs(xml) {
  return [
    ...new Set(
      Array.from(
        xml.matchAll(
          /<loc>https:\/\/www\.bestreviews\.guide\/([a-z0-9-]{2,140})<\/loc>/g,
        ),
        (m) => m[1],
      ).filter(
        (s) =>
          ![
            'redirect',
            'categories',
            'categories-search',
            'privacy-policy',
            'about',
            'contact',
            'disclaimer',
            'terms-of-service',
          ].includes(s),
      ),
    ),
  ]
}
async function topics(db, date, signal, download = fetch) {
  const last = db.get('catalogue', 0)
  if (Date.now() - last > 7 * 86400000) {
    const get = async (url) => {
      const timeout = AbortSignal.timeout(25000)
      const response = await download(url, {
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      })
      if (!response.ok)
        throw Object.assign(Error('商品目录 HTTP ' + response.status), {
          blocked: [401, 403, 429].includes(response.status),
        })
      return response.text()
    }
    try {
      const index = await get(host + 'sitemap.xml')
      const maps = [
        ...new Set(
          Array.from(
            index.matchAll(
              /<loc>https:\/\/www\.bestreviews\.guide\/(sitemap\d+\.xml)<\/loc>/g,
            ),
            (m) => m[1],
          ),
        ),
      ]
      if (!maps.length) throw Error('未识别商品目录')
      for (const name of maps.slice(0, 5)) {
        const batch = slugs(await get(host + name))
        if (!batch.length) throw Error('目录为空')
        db.addTopics(batch)
      }
      db.set('catalogue', Date.now())
    } catch (e) {
      signal?.throwIfAborted()
      if (e.blocked) throw e
      if (!db.queue(date).length) db.addTopics(pages.map((p) => p.slug))
    }
  }
  return db.queue(date)
}
module.exports = { topics, slugs }
