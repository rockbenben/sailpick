const { _electron } = require('playwright-core')
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const dir = path.resolve('.check', 'run' + Date.now())
const errors = []
fs.mkdirSync(dir, { recursive: true })
require('./store.cjs').open(path.join(dir, 'products.db')).set('auto', false)
const launch = () =>
  _electron.launch({
    executablePath: path.resolve(
      process.argv.includes('--stage') ? '.check/stage' : 'dist',
      'SailPick/SailPick.exe',
    ),
    args: ['--user-data-dir=' + dir],
    timeout: 12000,
  })
async function test() {
  let app = await launch()
  try {
    let w = await app.firstWindow()
    await w.emulateMedia({ colorScheme: null })
    w.setDefaultTimeout(4500)
    w.on('pageerror', (e) => errors.push(e.message))
    // Scope all fixtures to this packaged test instance, not real login settings.
    await app.evaluate(({ app, session, nativeTheme }) => {
      app.getLoginItemSettings = () => ({ openAtLogin: false })
      app.setLoginItemSettings = () => {}
      session.defaultSession.webRequest.onBeforeRequest(
        { urls: ['https://*/*', 'http://*/*'] },
        (_, callback) => callback({ cancel: true }),
      )
      nativeTheme.themeSource = 'light'
    })
    await w.reload()
    await w.waitForSelector('.product')
    assert.match(
      await w.locator('#run').evaluate((e) => getComputedStyle(e).color),
      /255, 255, 255/,
    )
    await w.locator('#run').hover()
    await w.waitForTimeout(250)
    assert.equal(
      await w.locator('#run').evaluate((e) => getComputedStyle(e).color),
      'rgb(255, 255, 255)',
    )
    await w.locator('#task').focus()
    await w.keyboard.press('Enter')
    await w.getByText('今日新增', { exact: false }).first().waitFor()
    assert.equal(await w.locator('h1').innerText(), '采集任务')
    await w.click('[data-go=research]')
    await w.locator('[data-band="0"]').focus()
    await w.keyboard.press('Space')
    assert.equal(
      await w.locator('[data-band="0"]').getAttribute('aria-pressed'),
      'true',
    )
    await w.keyboard.press('Space')
    assert.equal(
      await w.locator('[data-band="0"]').getAttribute('aria-pressed'),
      'false',
    )
    await w.locator('[data-sort=price]').focus()
    await w.keyboard.press('Enter')
    assert.equal(
      await w.locator('[data-sort=price]').getAttribute('aria-sort'),
      'descending',
    )
    await w.keyboard.press('Enter')
    assert.equal(
      await w.locator('[data-sort=price]').getAttribute('aria-sort'),
      'ascending',
    )
    assert.match(
      await w.evaluate(async () => {
        try {
          await api.history('bad')
          return 'accepted'
        } catch (e) {
          return e.message
        }
      }),
      /无效/,
    )
    await app.evaluate(({ nativeTheme }) => {
      nativeTheme.themeSource = 'dark'
    })
    await w.waitForFunction(
      () => matchMedia('(prefers-color-scheme: dark)').matches,
    )
    assert.equal(
      await w.evaluate(() => getComputedStyle(document.body).backgroundColor),
      'rgb(19, 28, 43)',
    )
    await w.screenshot({ path: dir + '/dark.png' })
    await app.evaluate(({ nativeTheme }) => {
      nativeTheme.themeSource = 'light'
    })
    await w.waitForFunction(
      () => !matchMedia('(prefers-color-scheme: dark)').matches,
    )
    await w.click('[data-go=research]')

    await w.waitForSelector('.product')
    await w.waitForTimeout(500)
    console.log(
      await w.evaluate(() => [
        document.title,
        document.querySelector('#status').textContent,
        document.images.length,
      ]),
    )
    await w.screenshot({ path: '.check/screen.png' })
    await w.locator('[data-save]').first().click()
    for (let i = 0; i < 2; i++) await w.locator('[data-compare]').nth(i).click()
    await w.click('nav [data-go=compare]')
    assert.equal(await w.locator('.product').count(), 2)
    await w.click('[data-go=hot]')
    await w.click('.product')
    await w.click('#close')
    await w.click('[data-go=research]')
    await w.fill('#query', 'B0964XVV4D')
    assert.equal(await w.locator('.product').count(), 1)
    await w.click('#task')
    console.log(await w.innerText('#content'))
    const file = path.join(dir, 'saved.html')
    fs.writeFileSync(
      file,
      '<div data-component-type="s-search-result" data-asin="B000000001"><h2>Test Kitchen</h2></div>',
    )
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({ filePaths: [file] })
      dialog.showSaveDialog = async () => ({ filePath: file + '.csv' })
    }, file)
    await w.click('#import')
    await w.getByText('Test Kitchen').first().waitFor()
    await w.click('#export')
    await w.getByText('已导出 CSV').waitFor()
    assert.match(fs.readFileSync(file + '.csv', 'utf8'), /Test Kitchen/)
    await w.selectOption('#dataset', 'sample')
    await w.click('[data-go=settings]')
    await w.check('#auto')
    await w.check('#scheduled')
    await w.fill('#hour', '23:59')
    await w.click('#apply')
    await w.getByText('已保存采集计划').waitFor()
    const visible = await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0]
      win.close()
      return win.isVisible()
    })
    assert.equal(visible, false)
    await app.close()
    app = await launch()
    w = await app.firstWindow()
    await w.emulateMedia({ colorScheme: null })
    w.on('pageerror', (e) => errors.push(e.message))
    await app.evaluate(({ app, session }) => {
      app.getLoginItemSettings = () => ({ openAtLogin: false })
      app.setLoginItemSettings = () => {}
      session.defaultSession.webRequest.onBeforeRequest(
        { urls: ['https://*/*', 'http://*/*'] },
        (_, callback) => callback({ cancel: true }),
      )
    })
    await w.click('[data-go=saved]', { timeout: 4000 })
    assert.equal(await w.locator('.product').count(), 1)
    assert.equal(await w.innerText('#status'), '每日 23:59 自动采集')
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setSize(1040, 690),
    )
    await w.click('[data-go=research]')
    await w.screenshot({ path: '.check/narrow.png' })
    // Cancel an in-flight direct collection and verify the shared daily stop state.
    await app.evaluate(({ session }) => {
      const amazon = session.fromPartition('persist:amazon')
      amazon.fetch = async (_url, { signal }) =>
        new Promise((resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), {
            once: true,
          })
        })
    })
    await w.click('#task')
    await w.click('summary')
    await w.click('#direct')
    await w.getByText('停止采集', { exact: true }).waitFor()
    await w.click('#run')
    await w.waitForFunction(async () => {
      const state = await api.state()
      return !state.running && state.progress.stopped === true
    })
    assert.equal(await w.locator('details').evaluate((e) => e.open), true)
    await app.evaluate(({ session }) => {
      const amazon = session.fromPartition('persist:amazon')
      const html = Array.from(
        { length: 520 },
        (_, index) =>
          '<div id="gridItemRoot" data-asin="' +
          String(index).padStart(10, '0') +
          '"><h2>Test ' +
          index +
          '</h2></div>',
      ).join('')
      amazon.fetch = async () => new Response(html)
    })
    if (!(await w.locator('details').evaluate((e) => e.open)))
      await w.click('summary')
    await w.click('#direct')
    await w
      .locator('#content')
      .getByText('今日目标已完成 · 500 / 500')
      .waitFor({ timeout: 6000 })
    assert.equal((await w.evaluate(() => window.api.list(''))).length, 501)
    const collected = await w.evaluate(() => api.list('new'))
    assert.equal(collected.length, 500)
    assert.ok(
      collected.every(
        (row) =>
          row.url === 'https://www.amazon.com/gp/bestsellers/kitchen' &&
          row.provider === 'Amazon.com' &&
          row.observed,
      ),
    )

    console.log('500 simulated ASINs plus independent HTML import')
    // Compare and save live products across dates without losing the research filter.
    const older = '2000-01-01'
    require('./store.cjs')
      .open(path.join(dir, 'products.db'))
      .save(
        older,
        [{ asin: 'B900000001', title: 'Older comparison product', price: 12 }],
        '导入',
      )
    const updated = await w.evaluate(() => api.state())
    await app.evaluate(({ BrowserWindow }, next) => {
      BrowserWindow.getAllWindows()[0].webContents.send('update', next)
    }, updated)
    await w.click('[data-go=research]')
    await w.selectOption('#dataset', older)
    await w.getByText('Older comparison product').waitFor()
    await w.locator('[data-compare]').first().click()
    await w.locator('[data-save]').first().click()
    await w.selectOption('#dataset', updated.today)
    await w.waitForSelector('.product')
    await w.locator('[data-compare]').first().click()
    await w.locator('[data-save]').first().click()
    await w.click('nav [data-go=compare]')
    await w.locator('.compare-table').waitFor()
    assert.equal(await w.locator('.product').count(), 2)
    assert.equal(await w.locator('#dataset').inputValue(), '')
    await w.click('nav [data-go=saved]')
    await w.waitForSelector('.product')
    assert.equal(await w.locator('.product').count(), 2)
    await w.click('nav [data-go=research]')
    await w.waitForSelector('.product')
    assert.equal(await w.locator('#dataset').inputValue(), updated.today)
    assert.equal(await w.getByText('Older comparison product').count(), 0)
    // Simulate a late result arriving after the user changes the dataset.
    await w.click('[data-go=research]')
    const liveRows = await w.evaluate(() => api.list(''))
    await app.evaluate(({ ipcMain }, rows) => {
      ipcMain.removeHandler('list')
      ipcMain.handle('list', async () => {
        await new Promise((resolve) => setTimeout(resolve, 800))
        return rows.slice(0, 1)
      })
      ipcMain.removeHandler('history')
      ipcMain.handle('history', async () => {
        await new Promise((resolve) => setTimeout(resolve, 600))
        return []
      })
    }, liveRows)
    await w.selectOption('#dataset', 'sample')
    await w.waitForSelector('.product')
    await w.selectOption('#dataset', '')
    assert.equal(await w.locator('#export').isDisabled(), true)
    assert.equal(await w.locator('.product').count(), 0)
    await w.selectOption('#dataset', 'sample')
    await w.waitForSelector('.product')
    await w.waitForTimeout(900)
    assert.ok((await w.locator('.product').count()) > 1)
    await w.selectOption('#dataset', '')
    await w.waitForSelector('.product')
    await w.locator('.product').first().click()
    await w.selectOption('#dataset', 'sample')
    await w.waitForTimeout(700)
    assert.equal(await w.locator('dialog').evaluate((e) => e.open), false)
    assert.deepEqual(errors, [])
    const count = await w.evaluate(async () => (await api.state()).count)
    assert.equal(count, 500)
    console.log(
      'passed · keyboard, hover, theme, invalid IPC, import/export, persistence, tray, 500 synthetic entries',
    )
    console.log('EVIDENCE=' + dir)
  } finally {
    await app.close()
  }
}
test().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
