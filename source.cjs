const { load } = require('cheerio')
const { setTimeout: delay } = require('node:timers/promises')

const categories = {
  kitchen: '厨房餐饮',
  'home-garden': '家居用品',
  beauty: '美容个护',
  sporting: '运动户外',
  electronics: '电子产品',
  'pet-supplies': '宠物用品',
  'office-products': '办公用品',
  'toys-and-games': '玩具游戏',
  automotive: '汽车用品',
  hi: '工具家装',
  baby: '母婴用品',
  hpc: '健康护理',
  'lawn-garden': '园艺户外',
  wireless: '数码配件',
  'arts-crafts': '手工艺品',
  'musical-instruments': '乐器',
  industrial: '工业用品',
  fashion: '服饰鞋包',
  grocery: '食品饮料',
  videogames: '电子游戏',
}

function number(text, pattern) {
  const match = text?.replaceAll(',', '').match(pattern)
  return match ? Number(match[1]) : null
}

function parse(html, category = '导入商品') {
  if (
    /\/errors_page\/validateCaptcha|<title[^>]*>Robot Check|Enter the characters you see below/i.test(
      html,
    )
  ) {
    throw new Error(
      '亚马逊要求验证，已停止采集。可稍后重试或导入已保存的榜单网页。',
    )
  }
  const $ = load(html)
  const products = new Map()
  let cards = $(
    '[id="gridItemRoot"], .zg-item-immersion, [data-component-type="s-search-result"]',
  )
  if (!cards.length)
    cards = $(
      '.zg-grid-general-faceout, .p13n-sc-uncoverable-faceout, .s-result-item[data-asin]',
    )
  for (const element of cards) {
    const card = $(element)
    const link = card.find('a[href*="/dp/"],a[href*="/gp/product/"]').first()
    const asin =
      card.attr('data-asin') ||
      card.find('[data-asin]').first().attr('data-asin') ||
      link.attr('href')?.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})\b/)?.[1] ||
      card
        .find('[id]')
        .toArray()
        .map((node) => node.attribs.id)
        .find((id) => /^[A-Z0-9]{10}$/.test(id))
    if (!/^[A-Z0-9]{10}$/.test(asin) || products.has(asin)) continue

    const img = card
      .find(
        'img.s-image, img.p13n-product-image, img[src*="/images/I/"], a[href*="/dp/"] img[alt]',
      )
      .first()
    const name = card
      .find('h2, [class*="line-clamp"], .p13n-sc-truncate')
      .first()
      .text()
      .trim()
    const title = (name || img.attr('alt') || link.text())
      .replace(/\s+/g, ' ')
      .trim()
    if (!title) continue
    const src = img.attr('src') || ''
    const image =
      /^https:\/\/(?:m\.media-amazon\.com|images(?:-na)?\.ssl-images-amazon\.com|images\.amazon\.com)\/images\/I\//i.test(
        src,
      )
        ? src
        : ''
    const stars = card
      .find('.a-icon-alt, [aria-label*="out of 5 stars"]')
      .first()
    const rating = number(
      stars.attr('aria-label') || stars.text(),
      /([0-5](?:\.\d+)?)\s+out of 5/i,
    )
    const counts = card.find(
      'a[href*="customerReviews"] span, a .a-size-small, .a-size-base.s-underline-text, [aria-label*="ratings"]',
    )
    let reviews = null
    for (const count of counts) {
      const value = $(count).attr('aria-label') || $(count).text().trim()
      reviews = number(value, /^\(?(\d+)\)?(?: ratings?)?$/i)
      if (reviews != null) break
    }
    const price = number(
      card
        .find(
          '[class*="p13n-sc-price"], .a-price:not(.a-text-price) .a-offscreen, .a-color-price',
        )
        .first()
        .text(),
      /\$\s*(\d+(?:\.\d+)?)/,
    )
    const rank = number(
      card.find('.zg-bdg-text, .zg-badge-text').first().text(),
      /#\s*(\d+)/,
    )
    products.set(asin, {
      asin,
      title,
      category,
      image,
      price,
      rating,
      reviews,
      rank,
    })
  }
  return [...products.values()]
}

async function request(url, signal, download) {
  const timeout = AbortSignal.timeout(20000)
  try {
    let current = url
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
    for (let redirects = 0; redirects <= 5; redirects++) {
      // Electron's Response.url can be empty. Do not rely on it to detect followed redirects.
      const response = await download(current, {
        signal: combined,
        redirect: 'manual',
      })
      if (
        (response.redirected && !response.url) ||
        new URL(response.url || current).origin !== 'https://www.amazon.com'
      )
        throw new Error(
          '亚马逊页面已跳转至非美国站或来源无法核实，已停止采集。',
        )
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location')
        await response.body?.cancel()
        if (!location) throw new Error('亚马逊重定向来源无法核实，已停止采集。')
        const next = new URL(location, current)
        if (next.origin !== 'https://www.amazon.com')
          throw new Error('亚马逊页面已跳转至非美国站，已停止采集。')
        current = next.href
        continue
      }
      const sourceUrl = response.url || current
      if (response.status === 404) return { html: '', url: sourceUrl }
      if (!response.ok)
        throw new Error(`亚马逊返回 HTTP ${response.status}，请稍后重试。`)
      return { html: await response.text(), url: sourceUrl }
    }
    throw new Error('亚马逊重定向次数过多，请稍后重试。')
  } catch (error) {
    signal?.throwIfAborted()
    if (timeout.aborted) throw new Error('访问亚马逊超时，请稍后重试。')
    if (error instanceof TypeError)
      throw new Error('无法连接亚马逊美国站，请检查网络。')
    throw error
  }
}

async function collect({
  seen,
  onPage,
  onRequest = () => {},
  signal,
  download = fetch,
  resume,
  fresh = () => true,
}) {
  let empty = 0
  let first = true
  for (const page of [1, 2]) {
    for (const [slug, category] of Object.entries(categories)) {
      if (seen.size >= 500) return
      const url =
        'https://www.amazon.com/gp/bestsellers/' +
        slug +
        (page === 2 ? '?pg=2' : '')
      if (resume && resume !== url) continue
      resume = null
      if (!first) await delay(6000, undefined, { signal })
      first = false
      signal?.throwIfAborted()
      onRequest(url)
      const result = await request(url, signal, download)
      const products = parse(result.html, category)
      signal?.throwIfAborted()
      const rows = products
        .filter((row) => !seen.has(row.asin) && fresh(row.asin))
        .slice(0, 500 - seen.size)
      await onPage(
        rows,
        `${category} · 第 ${page} 页 · 新增 ${rows.length} 件`,
        result.url,
      )
      for (const row of rows) seen.add(row.asin)
      empty = products.length ? 0 : empty + 1
      if (empty === 3)
        throw new Error('连续三页未识别到商品，站点可能限制访问或已调整页面。')
    }
  }
}

module.exports = { collect, parse }
