const fs = require('node:fs')
const path = require('node:path')
const { version } = require('./package.json')
if (process.platform !== 'win32' || process.arch !== 'x64')
  throw Error('SailPick portable build requires Windows x64')
const out = process.argv.includes('--stage')
    ? '.check/stage/SailPick'
    : 'dist/SailPick',
  dest = out + '/resources/app'
fs.cpSync(path.dirname(require('electron')), out, { recursive: true })
fs.renameSync(out + '/electron.exe', out + '/SailPick.exe')
require('node:child_process').execFileSync(
  'node_modules/rcedit/bin/rcedit-x64.exe',
  [
    out + '/SailPick.exe',
    '--set-file-version',
    version,
    '--set-product-version',
    version,
    '--set-version-string',
    'OriginalFilename',
    'SailPick.exe',
    '--set-icon',
    'app.ico',
    '--set-version-string',
    'FileDescription',
    '蓝帆选品',
    '--set-version-string',
    'ProductName',
    'SailPick',
  ],
)
fs.rmSync(out + '/resources/default_app.asar', { force: true })
fs.mkdirSync(dest, { recursive: true })
fs.copyFileSync('LICENSE', out + '/LICENSE-SailPick.txt')
const notices = []
for (const [dir, pkg] of Object.entries(require('./package-lock.json').packages)) {
  if (!dir || pkg.dev) continue
  const file = fs.readdirSync(dir).find((name) => /^license(\.txt)?$/i.test(name))
  const name = path.basename(dir)
  const attribution = file
    ? fs.readFileSync(path.join(dir, file), 'utf8')
    : require('./' + dir + '/package.json').author
  notices.push(name + ' ' + pkg.version + ' (' + pkg.license + ')\n' + attribution)
}
fs.writeFileSync(out + '/THIRD-PARTY-NOTICES.txt', notices.join('\n\n'))
for (const name of [
  'app.ico',
  'index.html',
  'style.css',
  'ui.js',
  'sample.js',
  'preload.cjs',
  'package.json',
  'node_modules/lucide/dist/umd/lucide.min.js',
  'node_modules/lucide/LICENSE',
]) {
  fs.mkdirSync(path.dirname(dest + '/' + name), { recursive: true })
  fs.copyFileSync(name, dest + '/' + name)
}
require('esbuild').buildSync({
  entryPoints: ['main.cjs'],
  bundle: true,
  platform: 'node',
  external: ['electron'],
  outfile: dest + '/main.cjs',
  legalComments: 'eof',
})
