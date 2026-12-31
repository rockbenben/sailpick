const $ = (s) => document.querySelector(s)
const icon = (name) => '<i data-lucide="' + name + '"></i>'
const escapeText = (v) =>
  String(v)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const money = (n) => (n == null ? '—' : '$' + n.toFixed(2))
const num = (n) => (n == null ? '—' : n.toLocaleString('en-US'))
const pages = {
  research: ['产品调研', 'layout-dashboard'],
  hot: ['爆款挖掘', 'flame'],
  compare: ['竞品对比', 'columns-3'],
  saved: ['我的收藏', 'bookmark'],
  tasks: ['采集任务', 'database'],
  settings: ['应用设置', 'settings'],
}
let view = 'research',
  data = [],
  filtered = [],
  mode,
  state,
  query = '',
  category = '',
  band = '',
  sort = 'reviews',
  dir = -1,
  page = 1,
  version = 0,
  detailVersion = 0,
  loading = false,
  timer
const sample = () => mode === 'sample'
const collectionView = () => ['compare', 'saved'].includes(view)
const dataSource = () => (collectionView() && !sample() ? '' : mode)
const key = (k) => (sample() ? 'sample' : 'live') + k
const read = (k) => JSON.parse(localStorage.getItem(key(k)) || '[]')
const has = (k, id) => read(k).includes(id)
const notify = (s) => {
  clearTimeout(timer)
  $('#toast').textContent = s
  $('#toast').hidden = false
  timer = setTimeout(() => ($('#toast').hidden = true), 4000)
}
const ranges = [0, 10, 20, 30, 50, 100, Infinity]
const bands = ['$0–10', '$10–20', '$20–30', '$30–50', '$50–100', '$100+']
const inside = (x, i) =>
  x.price != null && x.price >= ranges[i] && x.price < ranges[+i + 1]
const score = (x) =>
  x.rating == null || x.reviews == null
    ? null
    : Math.round(
        (60 * x.rating) / 5 + 40 * Math.min(1, Math.log10(1 + x.reviews) / 4),
      )
const formula =
  '潜力分 = 星级 ÷ 5 × 60 + log₁₀(评论数 + 1) × 10，评论项最多 40 分。缺少星级或评论数时不打分。分数反映口碑和关注度，不能推算销量或利润。'
function toggle(k, id) {
  const set = new Set(read(k))
  if (set.has(id)) set.delete(id)
  else if (k === 'compare' && set.size >= 4)
    return notify('最多同时对比 4 件商品')
  else set.add(id)
  localStorage.setItem(key(k), JSON.stringify([...set]))
}
function shell() {
  $('h1').textContent = pages[view][0]
  $('nav').innerHTML = Object.entries(pages)
    .slice(0, 5)
    .map(
      ([k, [title, img]], i) =>
        (i === 0
          ? '<label>选品工作台</label>'
          : i === 4
            ? '<label>数据管理</label>'
            : '') +
        '<button data-go="' +
        k +
        '" class="' +
        (view === k ? 'active' : '') +
        '">' +
        icon(img) +
        title +
        (k === 'compare' || k === 'saved'
          ? '<b>' + (read(k).length || '') + '</b>'
          : '') +
        '</button>',
    )
    .join('')
  const hide = ['tasks', 'settings'].includes(view)
  $('#dataset').hidden = $('#export').hidden = hide
  $('#dataset').innerHTML =
    '<option value="">实时商品库</option>' +
    (collectionView()
      ? ''
      : '<option value="new">今日新增</option>' +
        (state.extra ? '<option value="extra">追加采集</option>' : '') +
        state.dates.map((d) => '<option>' + d + '</option>').join('')) +
    '<option value="sample">2023 历史样本</option>'
  $('#dataset').value = dataSource()
  $('#run').innerHTML = state.running
    ? icon('square') + '停止采集'
    : state.count >= 500
      ? icon('check') + '今日已完成'
      : icon('refresh-cw') + '立即采集'
  $('#run').disabled = state.count >= 500 && !state.running
  $('#task').innerHTML =
    '<div class="flex">' +
    icon('cloud-download') +
    '今日新增<span class="spacer"></span>' +
    icon('chevron-right') +
    '</div><progress value="' +
    state.count +
    '" max="500"></progress><b>' +
    state.count +
    '</b> / 500 <small>件商品</small>'
  $('#status').textContent = state.running
    ? '正在采集 ' + state.count + ' / 500'
    : state.auto
      ? '每日 ' + state.hour + ' 自动采集'
      : '手动采集'
  lucide.createIcons()
}
function charts() {
  const counts = bands.map(
    (_, i) => filtered.filter((p) => inside(p, i)).length,
  )
  const limit = Math.max(4, Math.ceil(Math.max(...counts) / 4 / 5) * 20)
  const prices = filtered.map((p) => p.price).filter((v) => v != null)
  const cats = Object.entries(Object.groupBy(filtered, (p) => p.category))
    .map(([c, a]) => [c, a.length])
    .sort((a, b) => b[1] - a[1])
  if (cats.length > 6)
    cats.splice(5, Infinity, [
      '其他类目',
      cats.slice(5).reduce((n, c) => n + c[1], 0),
    ])
  const colors = [
    '#326cf4',
    '#28bcbb',
    '#ffb548',
    '#8973ee',
    '#ff8368',
    '#c9d4e7',
  ]
  let total = 0
  const gradient = cats.map(([, n], i) => {
    const start = total
    total += (n * 100) / filtered.length
    return colors[i] + ' ' + start + '% ' + total + '%'
  })
  return (
    '<div class="cards"><article><div class="title"><h2>价格带分布</h2><small>平均售价　<strong>' +
    money(
      prices.length ? prices.reduce((a, b) => a + b, 0) / prices.length : null,
    ) +
    '</strong></small></div><div class="plot">' +
    [0, 1, 2, 3, 4]
      .map(
        (i) =>
          '<div class="axis" style="bottom:' +
          i * 25 +
          '%"><span>' +
          (limit * i) / 4 +
          '</span></div>',
      )
      .join('') +
    counts
      .map(
        (n, i) =>
          '<div class="bin" data-band="' +
          i +
          '" role="button" tabindex="0" aria-pressed="' +
          (band === String(i)) +
          '" title="筛选 ' +
          bands[i] +
          '"><div style="height:' +
          (n * 100) / limit +
          '%"><b>' +
          n +
          '</b></div><label>' +
          bands[i] +
          '</label></div>',
      )
      .join('') +
    '</div></article><article><h2>类目分布</h2><div class="chart"><div class="ring" style="background:' +
    (gradient.length ? 'conic-gradient(' + gradient + ')' : 'var(--line)') +
    '"><div><b>' +
    filtered.length +
    '</b><small>商品总数</small></div></div><div class="legend">' +
    cats
      .map(
        ([c, n], i) =>
          '<div><i style="background:' +
          colors[i] +
          '"></i>' +
          escapeText(c) +
          '<b>' +
          ((100 * n) / filtered.length).toFixed(1) +
          '%</b></div>',
      )
      .join('') +
    '</div></div></article></div>'
  )
}
function product(p) {
  return (
    '<div class="product" role="button" tabindex="0" data-id="' +
    p.asin +
    '"><div class="thumb">' +
    (p.image
      ? '<img alt="" src="' + escapeText(p.image) + '">'
      : icon('package')) +
    '</div><div><span class="name" title="' +
    escapeText(p.title) +
    '">' +
    escapeText(p.title) +
    '</span><small>' +
    p.asin +
    '</small></div></div>'
  )
}
const rating = (p) =>
  p.rating == null ? '—' : '<span class="star">★</span> ' + p.rating.toFixed(1)
const potential = (p) =>
  p.score == null
    ? '—'
    : '<span class="score ' +
      (p.score < 80 ? 'mid' : '') +
      '">' +
      p.score +
      '</span>'
function table() {
  const cols = {
    price: '售价',
    rating: '评分',
    reviews: '评论数',
    score: '潜力分',
  }
  page = Math.min(page, Math.ceil(filtered.length / 20) || 1)
  const rows = filtered.slice((page - 1) * 20, page * 20)
  return (
    '<table><thead><tr><th></th><th style="width:34%">商品信息</th><th>类目</th>' +
    Object.entries(cols)
      .map(
        ([k, v]) =>
          '<th data-sort="' +
          k +
          '" tabindex="0" aria-sort="' +
          (sort === k ? (dir < 0 ? 'descending' : 'ascending') : 'none') +
          '" title="' +
          (k === 'score' ? formula : '点击排序') +
          '">' +
          v +
          ' ' +
          icon(
            sort === k
              ? dir < 0
                ? 'arrow-down'
                : 'arrow-up'
              : 'chevrons-up-down',
          ) +
          '</th>',
      )
      .join('') +
    '<th>收藏</th></tr></thead><tbody>' +
    rows
      .map(
        (p) =>
          '<tr><td><input type="checkbox" aria-label="加入竞品对比" data-compare="' +
          p.asin +
          '" ' +
          (has('compare', p.asin) ? 'checked' : '') +
          '></td><td>' +
          product(p) +
          '</td><td>' +
          escapeText(p.category) +
          '</td><td class="price">' +
          money(p.price) +
          '</td><td>' +
          rating(p) +
          '</td><td>' +
          num(p.reviews) +
          '</td><td>' +
          potential(p) +
          '</td><td><button class="icon ' +
          (has('saved', p.asin) ? 'saved' : '') +
          '" aria-label="切换收藏" aria-pressed="' +
          has('saved', p.asin) +
          '" title="切换收藏" data-save="' +
          p.asin +
          '">' +
          icon('bookmark') +
          '</button></td></tr>',
      )
      .join('') +
    '</tbody></table>' +
    (rows.length
      ? '<div class="flex pager"><small>共 ' +
        filtered.length +
        ' 件</small><span class="spacer"></span><button id="prev" ' +
        (page === 1 ? 'disabled' : '') +
        '>上一页</button>' +
        page +
        ' / ' +
        Math.ceil(filtered.length / 20) +
        '<button id="next" ' +
        (page * 20 >= filtered.length ? 'disabled' : '') +
        '>下一页</button></div>'
      : '<div class="empty">' +
        (!data.length
          ? '实时商品库暂无数据。可立即采集，或在采集任务中导入网页。'
          : view === 'saved'
            ? '当前条件下暂无收藏，点击商品右侧的书签即可收藏。'
            : '没有匹配的商品，请调整筛选条件。') +
        '</div>')
  )
}
function compare() {
  const metrics = {
    类目: (p) => escapeText(p.category),
    售价: (p) => money(p.price),
    与最低价差: (p) =>
      p.price == null
        ? '—'
        : money(
            p.price - Math.min(...filtered.map((x) => x.price ?? Infinity)),
          ),
    评分: rating,
    评论数: (p) => num(p.reviews),
    类目排名: (p) => (p.rank ? '#' + p.rank : '—'),
    潜力分: potential,
    数据日期: (p) => p.date,
    操作: (p) => '<button data-compare="' + p.asin + '">移除</button>',
  }
  return (
    '<article><div class="title"><h2>已选 ' +
    filtered.length +
    ' / 4 件</h2><button data-go="research">选择商品</button></div>' +
    (filtered.length
      ? '<table class="compare-table"><tr><th style="width:115px">对比项</th>' +
        filtered.map((p) => '<td>' + product(p) + '</td>').join('') +
        '</tr>' +
        Object.entries(metrics)
          .map(
            ([k, fn]) =>
              '<tr><th>' +
              k +
              '</th>' +
              filtered.map((p) => '<td>' + fn(p) + '</td>').join('') +
              '</tr>',
          )
          .join('') +
        '</table>'
      : '<div class="empty">在产品调研中勾选商品，即可并排对比。<br>历史样本和实时商品分别保存；实时商品对比采用各 ASIN 的最新记录。</div>') +
    '</article>'
  )
}
function report() {
  const totals = new Map(state.totals.map((x) => [x.date, x.count]))
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(state.today + 'T12:00:00')
    d.setDate(d.getDate() - 6 + i)
    return d.toLocaleDateString('sv-SE')
  })
  const progress = state.progress
  const info =
    state.count === 500
      ? '今日已达标'
      : state.running
        ? '采集中'
        : progress.date !== state.today
          ? '等待采集'
          : progress.stopped
            ? '已手动停止'
            : progress.attempts >= 4
              ? '今日自动尝试已结束'
              : '可手动继续'
  return (
    '<article class="block"><div class="title"><h2>最近 7 天 · ' +
    days.filter((d) => totals.get(d) === 500).length +
    ' 天达标</h2><small>' +
    info +
    '</small></div><div class="flex" style="justify-content:space-between">' +
    days
      .map(
        (d) =>
          '<div style="text-align:center"><small>' +
          d.slice(5) +
          '</small><p><b class="report-total ' +
          (totals.get(d) === 500 ? 'complete' : '') +
          '">' +
          (totals.get(d) ?? (d === state.today ? '0' : '—')) +
          '</b></p></div>',
      )
      .join('') +
    '</div><small>仅统计首次入库的每日采集商品。导入和追加批次不占每日额度。横线表示没有采集记录。</small></article>'
  )
}
function render() {
  const active = document.activeElement
  const focused = active?.id === 'query'
  const taskDetails = $('#content details')?.open
  const selector = active?.id
    ? '#' + CSS.escape(active.id)
    : ['go', 'compare', 'save', 'sort', 'band', 'id']
        .map((k) =>
          active?.dataset?.[k] != null
            ? '[data-' + k + '="' + CSS.escape(active.dataset[k]) + '"]'
            : '',
        )
        .find(Boolean)
  const pos = focused ? $('#query').selectionStart : 0
  shell()
  let html
  if (view === 'settings') {
    html =
      '<article><h2>采集计划</h2><p>按电脑本地时间启动，未满 500 件时每天最多自动执行四轮。关闭到托盘后可继续采集。退出程序或关机将暂停，下次启动时会检查当天进度。</p><label class="flex row"><input id="auto" type="checkbox" ' +
      (state.auto ? 'checked' : '') +
      '>启用每日采集<input type="time" id="hour" value="' +
      state.hour +
      '"></label><label class="flex row"><input id="login" type="checkbox" ' +
      (state.login ? 'checked' : '') +
      (state.packaged ? '' : ' disabled') +
      '>登录 Windows 时启动应用</label><label class="flex row"><input type="checkbox" id="scheduled" ' +
      (state.scheduled ? 'checked' : '') +
      (state.packaged ? '' : ' disabled') +
      '>关闭主窗口时保留在系统托盘，继续每日采集</label><button class="primary" id="apply">保存设置</button></article>'
  } else if (view === 'tasks') {
    html =
      '<article class="block"><div class="title"><h2>美国站商品 · 今日新增 ' +
      state.count +
      ' / 500 件</h2><button id="import">' +
      icon('upload') +
      '导入网页</button></div><div class="checks">' +
      [
        ['历史唯一 ASIN', state.library],
        [
          '今日扫描选品页',
          state.progress.date === state.today ? state.progress.scanned || 0 : 0,
        ],
        [
          '今日过滤重复报价',
          state.progress.date === state.today ? state.progress.skipped || 0 : 0,
        ],
        ['追加采集', state.extra],
      ]
        .map(
          ([label, n]) =>
            '<div><small>' + label + '</small><b>' + num(n) + '</b></div>',
        )
        .join('') +
      '</div><p>从 BestReviews.guide 获取美国站报价，优先扫描新选品页。已采集或导入过的 ASIN 自动跳过。第三方报价可能滞后，请以亚马逊详情页为准。</p><div class="flex"><button id="new" class="primary">查看今日新增</button> ' +
      (state.extra ? '<button id="extra">查看追加采集</button>' : '') +
      '<button id="live">全部商品</button> <button data-go="settings">采集计划</button></div><details style="margin-top:16px"><summary>亚马逊畅销榜直采与人工验证</summary><p>直采触发验证时会暂停。打开亚马逊完成验证后再点直采，或读取窗口中的商品。</p><button id="direct" ' +
      (state.running || state.count >= 500 ? 'disabled' : '') +
      '>直采畅销榜</button> <button id="verify">打开亚马逊</button> <button id="capture">读取当前页</button></details></article>' +
      report() +
      '<article><h2>采集记录</h2><p>' +
      (state.logs.length ? '' : '尚无采集记录') +
      '</p>' +
      state.logs
        .map(
          (l) =>
            '<div class="flex row"><small>' +
            l.time +
            '</small>' +
            escapeText(l.message) +
            '</div>',
        )
        .join('') +
      '</article>'
  } else if (loading) {
    filtered = []
    $('#export').disabled = true
    html = '<div class="empty" role="status">正在读取商品…</div>'
  } else {
    filtered = data.filter(
      (p) =>
        (view !== 'saved' || has('saved', p.asin)) &&
        (view !== 'compare' || has('compare', p.asin)) &&
        (view !== 'hot' || p.score >= 75) &&
        (!category || p.category === category) &&
        (band === '' || inside(p, band)) &&
        (
          p.title +
          ' ' +
          p.asin +
          ' ' +
          (p.url?.split('/').pop().replaceAll('-', ' ') || '')
        )
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
    filtered.sort((a, b) =>
      a[sort] == null
        ? b[sort] == null
          ? 0
          : 1
        : b[sort] == null
          ? -1
          : dir * (a[sort] - b[sort]),
    )
    $('#export').disabled = !filtered.length
    if (view === 'compare') html = compare()
    else
      html =
        (view === 'research'
          ? charts()
          : view === 'hot'
            ? '<article class="block"><h2>潜力分 ≥ 75 的商品</h2><p>' +
              formula +
              '</p></article>'
            : '') +
        '<article class="panel"><div class="filters"><h2>商品列表</h2><small>' +
        filtered.length +
        ' 件</small><span class="spacer"></span><div class="search">' +
        icon('search') +
        '<input id="query" aria-label="搜索商品名称或 ASIN" type="search" placeholder="搜索商品名称或 ASIN" value="' +
        escapeText(query) +
        '"></div><select id="category" aria-label="类目筛选"><option value="">全部类目</option>' +
        [...new Set(data.map((p) => p.category))]
          .map(
            (c) =>
              '<option ' +
              (category === c ? 'selected' : '') +
              '>' +
              escapeText(c) +
              '</option>',
          )
          .join('') +
        '</select><select id="band" aria-label="价格筛选"><option value="">全部价格</option>' +
        bands
          .map(
            (b, i) =>
              '<option value="' +
              i +
              '" ' +
              (band === String(i) ? 'selected' : '') +
              '>' +
              b +
              '</option>',
          )
          .join('') +
        '</select><button data-go="compare">' +
        icon('columns-3') +
        '对比 (' +
        read('compare').length +
        ')</button></div>' +
        table() +
        '</article>'
  }
  $('#content').innerHTML = html
  lucide.createIcons()
  if (taskDetails && $('#content details')) $('#content details').open = true
  if (focused && $('#query')) {
    $('#query').focus()
    $('#query').setSelectionRange(pos, pos)
  } else if (selector && !active?.isConnected)
    $(selector)?.focus({ preventScroll: true })
}

function go(v) {
  const previousSource = dataSource()
  ++detailVersion
  view = v
  page = 1
  category = query = band = ''
  sort = v === 'hot' ? 'score' : 'reviews'
  dir = -1
  if (previousSource !== dataSource()) {
    data = []
    filtered = []
    loading = true
    render()
    void refresh()
  } else render()
  $('main').scrollTop = 0
}
async function refresh() {
  const ticket = ++version
  try {
    const source = dataSource()
    const rows = source === 'sample' ? samples : await api.list(source)
    if (ticket !== version) return
    data = rows.map((p) => ({ ...p, score: score(p) }))
  } catch (error) {
    if (ticket !== version) return
    notify('读取商品失败：' + (error?.message || error))
  } finally {
    if (ticket === version) {
      loading = false
      render()
    }
  }
}
async function change(value) {
  ++detailVersion
  mode = value
  data = []
  filtered = []
  loading = true
  localStorage.mode = mode
  category = query = band = ''
  page = 1
  render()
  await refresh()
}
function modal(title, html) {
  $('dialog').innerHTML =
    '<div class="title"><h2>' +
    title +
    '</h2><button class="icon" id="close" aria-label="关闭对话框">' +
    icon('x') +
    '</button></div>' +
    html
  lucide.createIcons()
  if (!$('dialog').open) $('dialog').showModal()
}
async function detail(id) {
  const p = data.find((x) => x.asin === id)
  if (!p) return
  const ticket = ++detailVersion
  const history = sample() ? [] : await api.history(id)
  if (ticket !== detailVersion) return
  modal(
    '商品详情',
    '<div class="flex"><div class="thumb">' +
      (p.image ? '<img src="' + escapeText(p.image) + '">' : icon('package')) +
      '</div>' +
      escapeText(p.title) +
      '</div><p>' +
      id +
      ' · ' +
      escapeText(p.provider || p.source) +
      (p.observed ? ' · ' + new Date(p.observed).toLocaleString() : '') +
      ' · ' +
      escapeText(p.category) +
      '</p><div class="flex row"><b>' +
      money(p.price) +
      '</b>' +
      rating(p) +
      '　评论 ' +
      num(p.reviews) +
      '　类目排名 ' +
      (p.rank ? '#' + p.rank : '—') +
      '　潜力分 ' +
      potential(p) +
      '</div><p>' +
      formula +
      '</p>' +
      (history.length
        ? '<h3>最近 30 次记录</h3>' +
          history
            .map(
              (x) =>
                '<div class="flex row">' +
                x.date +
                '　' +
                money(x.price) +
                '　' +
                rating(x) +
                '　评论 ' +
                num(x.reviews) +
                '</div>',
            )
            .join('')
        : '') +
      '<button id="open" class="primary">在亚马逊查看 ' +
      icon('external-link') +
      '</button>',
  )
  $('#open').onclick = () => api.product(id)
}
document.addEventListener(
  'error',
  (e) => {
    if (e.target.tagName === 'IMG') {
      e.target.parentNode.innerHTML = icon('package')
      lucide.createIcons()
    }
  },
  true,
)
document.onkeydown = (e) => {
  if (
    ['Enter', ' '].includes(e.key) &&
    e.target.matches('[data-id],[data-sort],[data-band],#task')
  ) {
    e.preventDefault()
    e.target.click()
  }
}
document.oninput = (e) => {
  if (e.target.id === 'query' && !e.isComposing) {
    query = e.target.value
    page = 1
    render()
  }
}
document.onchange = (e) => {
  if (e.target.id === 'dataset') return change(e.target.value)
  if (e.target.id === 'category') category = e.target.value
  else if (e.target.id === 'band') band = e.target.value
  else return
  page = 1
  render()
}
document.onclick = async (e) => {
  const el = e.target.closest(
    'button,[data-id],[data-sort],[data-band],[data-compare],#task',
  )
  if (!el) return
  const { go: v, id, sort: s, band: b, compare: c, save: f } = el.dataset
  if (v) return go(v)
  if (id) return detail(id)
  if (c || f) {
    toggle(c ? 'compare' : 'saved', c || f)
    return render()
  }
  if (s) {
    dir = sort === s ? -dir : -1
    sort = s
    page = 1
    return render()
  }
  if (b != null) {
    band = band === b ? '' : b
    page = 1
    return render()
  }
  switch (el.id) {
    case 'close':
      ++detailVersion
      return $('dialog').close()
    case 'task':
      return go('tasks')
    case 'verify':
      return api.verify()
    case 'new':
    case 'extra':
    case 'live':
      await change(el.id === 'live' ? '' : el.id)
      return go('research')
    case 'help':
      ++detailVersion
      return modal(
        '使用说明',
        '<p>美国站公开报价按本机日期保存，每日目标为 500 个从未入库的 ASIN。点击今日新增查看结果和错误。验证码或网络限制可能导致采集不足。</p><p>2023 历史样本来自 Hugging Face 的 milistu/AMAZON-Products-2023 数据集，仅供体验。切换标题旁的数据源可查看实时库或指定日期。</p><p>点击商品可查看历史记录，勾选最多四件进行对比。收藏和对比跨日期保留，实时商品展示各 ASIN 的最近记录，返回调研时保留此前日期选择。价格带含下限、不含上限，均价忽略缺失价格。</p><p>' +
          formula +
          '</p>',
      )
    case 'prev':
    case 'next':
      page += el.id === 'prev' ? -1 : 1
      render()
      return $('.panel').scrollIntoView()
    case 'direct':
      return api.run('amazon')
    case 'run':
      if (state.running) return api.stop()
      go('tasks')
      return api.run()
    case 'apply':
      if (!$('#hour').value) return notify('请选择采集时间')
      state = await api.settings({
        auto: $('#auto').checked,
        hour: $('#hour').value,
        login: $('#login').checked,
        scheduled: $('#scheduled').checked,
      })
      render()
      return notify('已保存采集计划')
    case 'capture':
    case 'import': {
      const n = await api[el.id]()
      if (n) {
        await change('')
        go('research')
      } else if (n === 0) notify('未新增商品，请检查网页内容或当天已有记录')
      return
    }
    case 'export':
      if (
        await api.export([
          [
            'ASIN',
            '商品名称',
            '类目',
            '售价 USD',
            '评分',
            '评论数',
            '类目排名',
            '潜力分',
            '日期',
            '来源',
            '入库方式',
            '来源页面',
            '采集时间 UTC',
            'Amazon.com 商品页',
          ],
          ...filtered.map((p) => [
            p.asin,
            p.title,
            p.category,
            p.price,
            p.rating,
            p.reviews,
            p.rank,
            p.score,
            p.date,
            p.provider || p.source,
            p.source,
            p.url,
            p.observed,
            'https://www.amazon.com/dp/' + p.asin,
          ]),
        ])
      )
        notify('已导出 CSV')
  }
}
window.onunhandledrejection = (e) =>
  notify(String(e.reason?.message || e.reason))
async function init() {
  state = await api.state()
  api.error((message) => notify(message))
  mode = localStorage.mode ?? (state.dates.length ? '' : 'sample')
  if (
    (mode === 'extra' && !state.extra) ||
    (mode &&
      !['sample', 'new', 'extra'].includes(mode) &&
      !state.dates.includes(mode))
  )
    mode = ''
  api.update((next) => {
    const stopped = state.running && !next.running
    const firstLive =
      !state.dates.length && next.dates.length && !localStorage.mode
    state = next
    if (stopped) notify(state.logs[0].message)
    if (firstLive && view !== 'settings') return change('')
    if (view === 'settings') shell()
    else if (sample()) render()
    else refresh()
  })
  await refresh()
}
init()
