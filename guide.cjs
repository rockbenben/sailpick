const { load } = require('cheerio')
const { setTimeout: delay } = require('node:timers/promises')
const { day } = require('./store.cjs')
const groups = {
  厨房餐饮:
    'air-fryers coffee-makers blenders rice-cookers toaster-ovens electric-kettles food-processors juicers slow-cookers stand-mixers espresso-machines cookware-sets ice-makers bread-machines',
  家居用品:
    'robotic-vacuums upright-vacuums vacuum-mops handheld-vacuums air-purifiers humidifiers dehumidifiers tower-fans steam-mops ceiling-fans carpet-cleaners space-heaters cordless-vacuums',
  电子产品:
    'laptops gaming-laptops cable-modem dell-laptops roku-devices 55-inch-tvs 43-inch-tvs 32-inch-smart-tvs bluetooth-speakers wireless-earbuds soundbars projectors tablets printers webcams',
  运动户外:
    'inflatable-paddle-boards instant-tents beach-chairs cooler-like-yeti camping-tents sleeping-bags exercise-bikes treadmills rowing-machines yoga-mats hiking-backpacks binoculars fishing-rods',
  工具家装:
    'cordless-drills pressure-washers portable-generators leaf-blowers chainsaws lawn-mowers tool-sets air-compressors laser-levels multimeters power-washers snow-blowers',
  宠物用品:
    'dog-beds cat-trees automatic-cat-feeders dog-crates cat-water-fountains dog-food cat-food cat-litter dog-strollers',
  办公用品:
    'office-chairs standing-desks paper-shredders label-makers laser-printers laminators desk-lamps scanners ergonomic-office-chairs',
  美容个护:
    'hair-dryers electric-toothbrushes water-flossers electric-shavers beard-trimmers hair-straighteners curling-irons hair-clippers massage-guns',
  汽车用品:
    'dash-cams car-vacuums jump-starters tire-inflators car-battery-chargers radar-detectors car-seat-covers',
  母婴用品:
    'baby-monitors strollers convertible-car-seats high-chairs baby-carriers baby-swings breast-pumps',
}
const lists = Object.entries(groups).map(([category, names]) =>
  names.split(' ').map((slug) => ({ category, slug })),
)
const pages = Array.from(
  { length: Math.max(...lists.map((x) => x.length)) },
  (_, i) => lists.map((list) => list[i]).filter(Boolean),
).flat()
const categories = {
  Other: '其他商品',
  'Home & Kitchen': '家居用品',
  'Kitchen & Dining': '厨房餐饮',
  'Sports & Outdoors': '运动户外',
  'Clothing, Shoes & Jewelry': '服饰鞋包',
  'Tools & Home Improvement': '工具家装',
  'Health & Household': '健康护理',
  'Musical Instruments': '乐器',
  'Arts, Crafts & Sewing': '手工艺品',
  'Video Games': '电子游戏',
  'Beauty & Personal Care': '美容个护',
  'Toys & Games': '玩具游戏',
  Electronics: '电子产品',
  Automotive: '汽车用品',
  'Baby Products': '母婴用品',
  'Office Products': '办公用品',
  'Pet Supplies': '宠物用品',
  'Patio, Lawn & Garden': '园艺户外',
  'Cell Phones & Accessories': '数码配件',
  'Industrial & Scientific': '工业用品',
  'Computers & Accessories': '电脑配件',
}
const origin = 'https://www.bestreviews.guide'
function validThrough(value, date) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false
  const stamp = Date.parse(value + 'T00:00:00Z')
  return (
    Number.isFinite(stamp) &&
    new Date(stamp).toISOString().slice(0, 10) === value &&
    value >= date
  )
}
function parseGuide(html, url, category, date) {
  const $ = load(html),
    products = new Map()
  if (!category) {
    const name = $('a[href^="/categories/"]').first().text().trim()
    category = categories[name] || name || '其他商品'
  }
  for (const tag of $('script[type="application/ld+json"]')) {
    try {
      const item = JSON.parse($(tag).text()),
        offer = item.offers
      if (
        item['@type'] !== 'Product' ||
        !item.name?.trim() ||
        offer?.priceCurrency !== 'USD' ||
        !(Number(offer.price) > 0) ||
        !Number.isFinite(Number(offer.price)) ||
        !validThrough(offer.priceValidUntil, date) ||
        !offer.availability?.endsWith('/InStock')
      )
        continue
      const ref = new URL(offer.url)
      const asin = ref.searchParams.get('productId')
      if (
        ref.origin !== origin ||
        ref.searchParams.get('source') !== 'amazon' ||
        !/^B[A-Z0-9]{9}$/.test(asin)
      )
        continue
      const link = new URL(
        Buffer.from(ref.searchParams.get('url'), 'base64url').toString(),
      )
      if (
        link.origin !== 'https://www.amazon.com' ||
        link.pathname !== '/dp/' + asin
      )
        continue
      let meta = {}
      try {
        meta = JSON.parse(
          Buffer.from(
            ref.searchParams.get('product_data'),
            'base64url',
          ).toString(),
        )
      } catch {}
      const image =
        String(item.image).match(
          /https:\/\/m\.media-amazon\.com\/images\/I\/[\w.+%-]+/,
        )?.[0] || ''
      products.set(asin, {
        asin,
        title: item.name.trim(),
        category,
        image,
        price: Number(offer.price),
        rating:
          meta.ratingScore > 0 && meta.ratingScore <= 5
            ? Number(meta.ratingScore)
            : null,
        reviews:
          Number.isInteger(meta.numberOfReviews) && meta.numberOfReviews >= 0
            ? meta.numberOfReviews
            : null,
        rank:
          Number.isInteger(meta.salesRank) && meta.salesRank > 0
            ? meta.salesRank
            : null,
        provider: 'BestReviews.guide',
        url,
        observed: new Date().toISOString(),
        validUntil: offer.priceValidUntil || null,
      })
    } catch {
      continue
    }
  }
  return [...products.values()]
}
async function guide({
  seen,
  signal,
  onPage,
  date = day(),
  start = 0,
  topics = pages,
  fresh = () => true,
  download = fetch,
  pause = delay,
}) {
  let failures = 0
  for (let i = start; i < topics.length && seen.size < 500; i++) {
    if (i > start) await pause(2100, undefined, { signal })
    signal?.throwIfAborted()
    if (day() !== date) throw Error('当日采集已结束')
    const { category, slug } = topics[i],
      url = origin + '/' + slug
    let rows = []
    try {
      const timeout = AbortSignal.timeout(18000)
      const response = await download(url, {
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      })
      if ([401, 403, 429].includes(response.status))
        throw Object.assign(
          Error('公开选品页限制访问 HTTP ' + response.status),
          { stop: true },
        )
      if (response.ok && new URL(response.url || url).origin === origin) {
        const html = await response.text()
        rows = parseGuide(html, url, category, date)
        if (!rows.length && /<title>Just a moment|<title>Captcha/i.test(html))
          throw Object.assign(Error('公开选品页要求验证'), { stop: true })
      }
    } catch (e) {
      signal?.throwIfAborted()
      if (e.stop) throw e
    }
    failures = rows.length ? 0 : failures + 1
    if (failures >= 6) throw Error('连续六个公开选品页没有可用报价，请稍后重试')
    const recognized = rows.length > 0
    const candidates = rows.filter((p) => !seen.has(p.asin) && fresh(p.asin))
    const skipped = rows.length - candidates.length
    rows = candidates.slice(0, 500 - seen.size)
    signal?.throwIfAborted()
    if (day() !== date) throw Error('当日采集已结束')
    await onPage(
      rows,
      'BestReviews.guide · ' +
        (category || rows[0]?.category || '选品') +
        ' / ' +
        slug +
        (recognized ? ' · 新增 ' : ' · 暂无可验证报价，保留待重试 · 新增 ') +
        rows.length +
        ' 件，过滤 ' +
        skipped +
        ' 件',
      i + 1,
      slug,
      skipped,
      recognized,
    )
    for (const p of rows) seen.add(p.asin)
  }
}
module.exports = { guide, parseGuide, pages }
