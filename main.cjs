const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  shell,
  Tray,
  Menu,
  nativeTheme,
} = require('electron')
const path = require('node:path'),
  fs = require('node:fs')
const { open, day } = require('./store.cjs')
const { collect, parse } = require('./source.cjs')
const { daily, due, stopDaily } = require('./daily.cjs')
const { pathToFileURL } = require('node:url')
let tray,
  quitting = false
function show() {
  win?.restore()
  win?.show()
  win?.focus()
}
function updateTray() {
  if (!db.get('scheduled', false)) {
    tray?.destroy()
    tray = null
  } else if (!tray) {
    tray = new Tray(path.join(__dirname, 'app.ico'))
    tray.setToolTip('蓝帆选品 · 后台采集')
    tray.on('click', show)
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: '打开蓝帆选品', click: show },
        { label: '退出并停止采集', click: () => app.quit() },
      ]),
    )
  }
}
let win,
  db,
  job,
  amazon,
  browser,
  paused,
  timer,
  displayDay = day()
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', show)
  app.on('before-quit', () => {
    quitting = true
    clearInterval(timer)
    job?.abort('app-quit')
  })
  app.on('window-all-closed', () => app.quit())
  app.whenReady().then(start)
}
function state() {
  return {
    today: day(),
    dates: db.dates(),
    count: db.seen(day()).size,
    library: db.stats(),
    extra: db.extraCount(),
    totals: db.totals(),
    scheduled: db.get('scheduled', false),
    progress: db.get('daily', {}),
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
  if (win && !win.isDestroyed()) win.webContents.send('update', state())
}
async function run(direct = false) {
  const date = day(),
    seen = db.seen(date)
  if (job || seen.size >= 500) return
  const controller = new AbortController()
  job = controller
  let result
  try {
    log(
      direct
        ? '开始采集美国站畅销榜'
        : '开始采集美国站公开报价 · BestReviews.guide',
    )
    if (!direct) await daily(db, job.signal, log)
    else
      await collect({
        seen,
        fresh: db.fresh,
        signal: job.signal,
        resume: paused?.date === date ? paused.url : null,
        onRequest: (url) => {
          paused = { date, url }
        },
        download: (url, options) =>
          amazon.fetch(url, {
            ...options,
            credentials: 'include',
            cache: 'no-store',
          }),
        onPage: async (rows, message, url) => {
          if (day() !== date || job.signal.aborted)
            throw Error('当日采集已结束')
          db.save(
            date,
            rows.map((row) => ({
              ...row,
              provider: 'Amazon.com',
              url,
              observed: new Date().toISOString(),
            })),
            '采集',
          )
          paused = null
          log(message || '已保存本页商品')
        },
      })
    result =
      db.seen(date).size === 500 ? '今日目标已完成' : '本轮已结束，未达到目标'
  } catch (e) {
    result = controller.signal.aborted ? '已停止采集' : String(e?.message || e)
  } finally {
    job = null
    if (!quitting) {
      try {
        log(result + ' · ' + db.seen(date).size + ' / 500')
      } catch (error) {
        console.error(error)
        if (win && !win.isDestroyed())
          win.webContents.send(
            'operation-error',
            '无法保存采集记录，请检查数据文件是否被占用。',
          )
      }
    }
  }
}
async function tick() {
  if (quitting || !win || win.isDestroyed()) return
  if (displayDay !== day()) {
    displayDay = day()
    win.webContents.send('update', state())
  }
  if (!job && due(db)) await run()
}
function reportError(error) {
  console.error(error)
  if (win && !win.isDestroyed())
    win.webContents.send('operation-error', String(error?.message || error))
}
function start() {
  amazon = require('electron').session.fromPartition('persist:amazon')
  amazon.setPermissionRequestHandler((_, __, allow) => allow(false))
  amazon.setPermissionCheckHandler(() => false)
  db = open(path.join(app.getPath('userData'), 'products.db'))
  if (process.platform === 'win32')
    app.setAppUserModelId('com.rockbenben.sailpick')
  const titleOverlay = () => ({
    color: nativeTheme.shouldUseDarkColors ? '#1c2536' : '#ffffff',
    symbolColor: nativeTheme.shouldUseDarkColors ? '#e5edf8' : '#445066',
    height: 44,
  })
  win = new BrowserWindow({
    show: !(db.get('scheduled', false) && process.argv.includes('--tray')),
    width: 1380,
    height: 920,
    minWidth: 1040,
    minHeight: 690,
    icon: path.join(__dirname, 'app.ico'),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#131c2b' : '#f5f7fb',
    titleBarStyle: 'hidden',
    titleBarOverlay: titleOverlay(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  win.removeMenu()
  const syncTheme = () => {
    if (!win.isDestroyed()) win.setTitleBarOverlay(titleOverlay())
  }
  nativeTheme.on('updated', syncTheme)
  win.once('closed', () => nativeTheme.removeListener('updated', syncTheme))
  updateTray()
  win.on('close', (e) => {
    if (tray && !quitting) {
      e.preventDefault()
      browser?.close()
      win.hide()
    }
  })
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
      const current = browser
      const url = current.webContents.getURL()
      const html = await current.webContents.executeJavaScript(
        'document.documentElement.outerHTML',
      )
      if (
        current.isDestroyed() ||
        browser !== current ||
        current.webContents.getURL() !== url
      )
        throw Error('页面已切换，请重新读取当前页')
      const rows = parse(html, '手动导入').map((row) => ({
        ...row,
        provider: 'Amazon.com',
        url,
        observed: new Date().toISOString(),
      }))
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
    list: (date) => {
      if (
        typeof date !== 'string' ||
        !/^(?:|new|extra|\d{4}-\d{2}-\d{2})$/.test(date)
      )
        throw Error('无效的数据来源')
      if (date === 'extra') return db.extras()
      if (date === 'new') {
        const ids = db.seen(day())
        return db.list(day()).filter((row) => ids.has(row.asin))
      }
      return db.list(date)
    },
    history: (asin) => {
      if (typeof asin !== 'string' || !/^[A-Z0-9]{10}$/.test(asin))
        throw Error('无效的商品编号')
      return db.history(asin)
    },
    run: (mode) => {
      if (mode !== undefined && mode !== 'amazon') throw Error('无效的采集方式')
      void run(mode === 'amazon').catch(reportError)
    },
    stop: () => {
      if (job && !job.signal.aborted) {
        stopDaily(db)
        job.abort()
      }
    },
    product: (asin) => {
      if (typeof asin === 'string' && /^[A-Z0-9]{10}$/.test(asin))
        return shell.openExternal('https://www.amazon.com/dp/' + asin)
    },
    settings: async ({ auto, hour, login, scheduled }) => {
      if ([auto, login, scheduled].some((value) => typeof value !== 'boolean'))
        throw Error('无效的采集设置')
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hour)) throw Error('请选择有效时间')
      db.set('scheduled', !!(auto && scheduled))
      updateTray()
      db.set('hour', hour)
      db.set('auto', !!auto)
      if (app.isPackaged && (state().login !== login || login))
        app.setLoginItemSettings({
          openAtLogin: !!login,
          args: scheduled && auto ? ['--tray'] : [],
        })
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
      if (
        !Array.isArray(rows) ||
        rows.some(
          (row) =>
            !Array.isArray(row) ||
            row.length !== 14 ||
            row.some(
              (cell) =>
                cell != null && !['string', 'number'].includes(typeof cell),
            ),
        )
      )
        throw Error('无效的导出数据')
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
  const index = path.join(__dirname, 'index.html')
  for (const [key, fn] of Object.entries(actions))
    ipcMain.handle(key, (event, arg) => {
      if (
        event.sender !== win.webContents ||
        event.senderFrame !== win.webContents.mainFrame ||
        event.senderFrame.url !== pathToFileURL(index).href
      )
        throw Error('此页面无权执行该操作')
      return fn(arg)
    })
  win.loadFile(index)
  const safeTick = () => {
    void tick().catch(reportError)
  }
  safeTick()
  timer = setInterval(safeTick, 30000)
}
