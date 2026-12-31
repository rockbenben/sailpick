const { _electron } = require('playwright-core')
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const dir = path.resolve('.check', 'run' + Date.now())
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
    w.setDefaultTimeout(4500)
    w.on('pageerror', console.error)
    await w.waitForSelector('.product')
    await w.waitForTimeout(1900)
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
    await w.click('[data-go=saved]', { timeout: 4000 })
    assert.equal(await w.locator('.product').count(), 1)
    assert.equal(await w.innerText('#status'), '每日 23:59 自动采集')
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setSize(1040, 690),
    )
    await w.click('[data-go=research]')
    await w.screenshot({ path: '.check/narrow.png' })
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
    await w.click('#task')
    await w.click('summary')
    await w.click('#direct')
    await w
      .locator('#content')
      .getByText('今日目标已完成 · 500 / 500')
      .waitFor({ timeout: 6000 })
    assert.equal((await w.evaluate(() => window.api.list(''))).length, 501)
    console.log('500 simulated ASINs plus independent HTML import')
    console.log('passed')
  } finally {
    await app.close()
  }
}
test().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
