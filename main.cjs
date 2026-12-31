const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron')
const path = require('node:path'),
  fs = require('node:fs')
const { open, day } = require('./store.cjs')
const { collect, parse } = require('./source.cjs')
let win,
  db,
  job,
  amazon,
  browser,
  paused,
  displayDay = day()
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    win?.restore()
    win?.show()
    win?.focus()
  })
  app.on('window-all-closed', () => app.quit())
  app.whenReady().then(start)
}
function state() {
  return {
    today: day(),
    dates: db.dates(),
    count: db.seen(day()).size,
    logs: db.get('logs', []),
    auto: db.get('auto', true),
    hour: db.get('hour', '08:00'),
    running: !!job,
    login: app.isPackaged && app.getLoginItemSettings().openAtLogin,
    packaged: app.isPackaged,
  }
}
function log(message) {
  db.set(
    'logs',
    [
      { time: new Date().toLocaleString('sv-SE'), message },
      ...db.get('logs', []),
    ].slice(0, 100),
  )
  if (!win.isDestroyed()) win.webContents.send('update', state())
}
async function run() {
  const date = day(),
    seen = db.seen(date)
  if (job || seen.size >= 500) return
  job = new AbortController()
  db.set('last', date)
  log('开始采集美国站畅销榜')
  let result
  try {
    await collect({
      seen,
      signal: job.signal,
      resume: paused?.date === date ? paused.url : null,
      download: (url, options) => {
        paused = { date, url }
        return amazon.fetch(url, {
          ...options,
          credentials: 'include',
          cache: 'no-store',
        })
      },
      onPage: async (rows, message) => {
        paused = null
        if (day() !== date || job.signal.aborted) throw Error('当日采集已结束')
        db.save(date, rows, '采集')
        log(message || '已保存本页商品')
      },
    })
    result =
      db.seen(date).size === 500
        ? '今日目标已完成'
        : '可用榜单已采集完毕，未达到目标'
  } catch (e) {
    result = job.signal.aborted ? '已停止采集' : e.message
  }
  job = null
  log(result + ' · ' + db.seen(date).size + ' / 500')
}
function tick() {
  const now = new Date()
  if (displayDay !== day()) {
    displayDay = day()
    win.webContents.send('update', state())
  }
  if (
    db.get('auto', true) &&
    db.get('last', '') !== day() &&
    now.toTimeString().slice(0, 5) >= db.get('hour', '08:00')
  )
    void run()
}
function start() {
  amazon = require('electron').session.fromPartition('persist:amazon')
  amazon.setPermissionRequestHandler((_, __, allow) => allow(false))
  db = open(path.join(app.getPath('userData'), 'products.db'))
  win = new BrowserWindow({
    width: 1380,
    height: 920,
    minWidth: 1040,
    minHeight: 690,
    backgroundColor: '#f5f7fb',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#ffffff', symbolColor: '#445066', height: 44 },
    webPreferences: { preload: path.join(__dirname, 'preload.cjs') },
  })
  win.removeMenu()
  win.on('closed', () => browser?.destroy())
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  const actions = {
    capture: async () => {
      if (
        !browser ||
        new URL(browser.webContents.getURL()).origin !==
          'https://www.amazon.com'
      )
        throw Error('请先打开亚马逊并进入榜单或搜索结果页')
      const html = await browser.webContents.executeJavaScript(
        'document.documentElement.outerHTML',
      )
      const rows = parse(html, '手动导入')
      const count = db.save(day(), rows, '导入')
      log('从亚马逊窗口导入或更新 ' + count + ' 件商品')
      return count
    },
    verify: () => {
      if (browser) {
        browser.focus()
        return
      }
      browser = new BrowserWindow({
        width: 1024,
        height: 760,
        webPreferences: {
          session: amazon,
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
        },
      })
      browser.removeMenu()
      browser.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      const onlyAmazon = (event, url) => {
        if (new URL(url).origin !== 'https://www.amazon.com')
          event.preventDefault()
      }
      browser.webContents.on('will-navigate', onlyAmazon)
      browser.webContents.on('will-redirect', onlyAmazon)
      browser.on('closed', () => {
        browser = null
      })
      return browser.loadURL(
        paused?.url || 'https://www.amazon.com/gp/bestsellers/kitchen',
      )
    },
    state,
    list: (date) => db.list(date),
    history: (asin) => db.history(asin),
    run: () => {
      void run()
    },
    stop: () => job?.abort(),
    product: (asin) => {
      if (/^[A-Z0-9]{10}$/.test(asin))
        return shell.openExternal('https://www.amazon.com/dp/' + asin)
    },
    settings: ({ auto, hour, login }) => {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hour)) throw Error('请选择有效时间')
      db.set('hour', hour)
      db.set('auto', !!auto)
      if (app.isPackaged && state().login !== login)
        app.setLoginItemSettings({ openAtLogin: !!login })
      return state()
    },
    import: async () => {
      const { filePaths } = await dialog.showOpenDialog(win, {
        properties: ['openFile', 'multiSelections'],
        filters: [{ name: 'Amazon HTML', extensions: ['html', 'htm'] }],
      })
      if (!filePaths.length) return
      const rows = new Map()
      for (const file of filePaths) {
        if (fs.statSync(file).size > 25000000)
          throw Error('单个网页不能超过 25 MB')
        for (const p of parse(fs.readFileSync(file, 'utf8'), '手动导入'))
          rows.set(p.asin, p)
      }
      const n = db.save(day(), [...rows.values()], '导入')
      log('导入或更新 ' + n + ' 件商品')
      return n
    },
    export: async (rows) => {
      const { filePath } = await dialog.showSaveDialog(win, {
        defaultPath: 'SailPick-' + day() + '.csv',
        filters: [{ name: 'CSV', extensions: ['csv'] }],
      })
      if (!filePath) return
      const cell = (v) =>
        '"' +
        String(v ?? '')
          .replace(/^([\s]*[=+@-])/, "'$1")
          .replaceAll('"', '""') +
        '"'
      fs.writeFileSync(
        filePath,
        '\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n'),
      )
      return true
    },
  }
  for (const [key, fn] of Object.entries(actions))
    ipcMain.handle(key, (_, arg) => fn(arg))
  win.loadFile('index.html').then(() => {
    tick()
    setInterval(tick, 30000)
  })
}
