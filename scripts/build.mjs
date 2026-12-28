// Build the Windows and Linux distributions from this checkout. Only named inputs are shipped.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { build } from 'esbuild'
import { zipFiles } from '../src/handoff.js'

process.chdir(path.resolve(import.meta.dirname, '..'))
const read = (file) => fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
const json = (file) => JSON.parse(read(file))
const pretty = (value) => JSON.stringify(value, null, 2) + '\n'
const text = (body) => Buffer.from(body.replaceAll('\n', '\r\n'))
const sha = (data) => createHash('sha256').update(data).digest('hex')

// Share the locked dependencies between the studio and exported work folders.
const pkg = json('package.json')
const lock = json('package-lock.json')
const identity = { name: 'kanadeus-kit', version: pkg.version }
Object.assign(lock, identity)
Object.assign(lock.packages[''], identity)
const starter = {}
for (const file of json('kit/files.json')) {
  assert.ok(/^[a-zA-Z0-9_./-]+$/.test(file) && !file.startsWith('/') && !file.includes('..'), file)
  const key = file.replace(/\.in$/, '')
  assert.ok(!Object.hasOwn(starter, key), 'Duplicate kit file ' + key)
  starter[key] = read('kit/' + file)
}
starter['package.json'] = pretty({
  ...identity,
  license: pkg.license,
  private: true,
  type: 'module',
  engines: pkg.engines,
  scripts: json('kit/scripts.json'),
  dependencies: pkg.dependencies,
  devDependencies: pkg.devDependencies,
})
starter['package-lock.json'] = pretty(lock)
const notices = ['LICENSE', 'NOTICE', 'IKI-LICENSE.txt']
for (const file of notices) starter[file] = read(file)

// These players can travel without the work folder. Their bundlers add Iki's MIT text.
const credits = '\n<!--\n' + starter.NOTICE + '\n' + starter.LICENSE + '\n-->\n'
for (const page of ['src/page.html', 'src/playback.html']) starter[page] += credits
const local = {
  ...starter,
  'studio.mjs': read('local/worker/studio.mjs'),
  'write.mjs': read('local/worker/write.mjs'),
  'START.md': read('kit/LOCAL.md'),
}
assert.ok(
  starter['README.md'].startsWith(starter['START.md']),
  'Keep the setup section of kit/README.md in sync with kit/START.md'
)
local['README.md'] = local['START.md'] + starter['README.md'].slice(starter['START.md'].length)

const data = (file, kind) => 'data:' + kind + ';base64,' + fs.readFileSync('media/' + file, 'base64')
const lesson = { poster: data('portrait.jpg', 'image/jpeg'), film: data('lesson.mp4', 'video/mp4') }
async function compile(input, platform, format, target) {
  const result = await build({
    ...input,
    platform,
    format,
    target,
    bundle: true,
    write: false,
    minify: true,
    legalComments: 'inline',
  })
  return result.outputFiles[0].text
}
// Give the desktop executable its kit explicitly. Importing it for tests
// exposes the same kit and server without opening a browser.
const contents = `
 import {serve as listen, start} from './local/server.mjs'
 export const agentTools=${JSON.stringify(local)}
 export const serve=options=>listen(agentTools,options)
 await start(serve)
`
const server = await compile({ stdin: { contents, resolveDir: process.cwd() } }, 'node', 'esm', 'node24')
const studio = (entry) => compile({ entryPoints: [entry] }, 'browser', 'iife', 'es2022')
const embedded = JSON.stringify({ starter, lesson }).replaceAll('<', '\\u003c')
const artwork = read('ARTWORK.md')
function page(script, styles = '') {
  let html = read('src/index.html')
  for (const [marker, body] of [
    ['<!--commission-->', read('src/intake.html')],
    ['<!--handoff-->', read('docs/commission.svg')],
    ['/*styles*/', read('src/desk.css') + read('src/lesson.css') + read('src/intake.css') + styles],
    [
      '<!--app-->',
      '<script id="resources" type="application/json">' +
        embedded +
        '</script>\n<script>' +
        script.replace(/<\/script/gi, '<\\/script') +
        '</script>',
    ],
  ]) {
    assert.equal(html.split(marker).length, 2, 'Expected exactly one ' + marker + ' in src/index.html')
    html = html.replace(marker, () => body)
  }
  return html + credits + '\n<!--\n' + starter['IKI-LICENSE.txt'] + '\n' + artwork + '\n-->\n'
}
const html = page(await studio('src/studio.js'))

// Both guides describe the same studio. Only getting started differs.
const guides = { Windows: read('windows/START HERE.txt'), Linux: read('linux/START HERE.txt') }
const shared = (guide) => guide.slice(guide.indexOf('YOUR FIRST COMMISSION'), guide.indexOf('TROUBLESHOOTING'))
assert.ok(shared(guides.Windows))
assert.equal(shared(guides.Linux), shared(guides.Windows), 'Keep both START HERE.txt files in sync')

const packaged = (page, launcher, guide, encode) => [
  ['Studio.html', Buffer.from(page)],
  ['start.mjs', Buffer.from(server)],
  launcher,
  ['START HERE.txt', encode(guide)],
  ...notices.map((file) => [file, encode(starter[file])]),
  ['ARTWORK.md', encode(artwork)],
]
const packages = {
  Windows: packaged(html, ['Start Kanadeus.cmd', text(read('windows/Start Kanadeus.cmd'))], guides.Windows, text),
  Linux: packaged(
    html.replaceAll('Start Kanadeus.cmd', 'start-kanadeus.sh'),
    ['start-kanadeus.sh', Buffer.from(read('linux/start-kanadeus.sh')), 0o100755],
    guides.Linux,
    (body) => Buffer.from(body)
  ),
}
// The public tag omits patch zero and the beta build number.
const tag = pkg.version.replace(/-beta\.\d+$/, '-beta').replace(/\.0-beta$/, '-beta')
for (const [system, entries] of Object.entries(packages)) {
  const output = 'dist/' + system.toLowerCase()
  fs.mkdirSync(output, { recursive: true })
  for (const [name, bytes, mode] of entries) {
    fs.writeFileSync(path.join(output, name), bytes)
    if (mode) fs.chmodSync(path.join(output, name), mode & 0o777)
  }
  // The zip writer records the local calendar date. A constant date gives stable bytes.
  const zip = Buffer.from(await zipFiles(entries, new Date(2026, 11, 19)).arrayBuffer())
  const filename = 'Kanadeus-v' + tag + '-' + system + '.zip'
  fs.writeFileSync('dist/' + filename, zip)
  fs.writeFileSync('dist/' + filename + '.sha256', sha(zip) + '  ' + filename + '\n')
  console.log(filename, zip.length + ' bytes', sha(zip))
}

// Prototype desktop shell. Electron itself comes from the Nix package.
const desktop = 'dist/desktop'
fs.mkdirSync(desktop, { recursive: true })
const { outputFiles } = await build({
  entryPoints: ['desktop/main.ts'],
  external: ['electron'],
  define: { AGENT_TOOLS: 'agentTools' },
  banner: { js: 'const agentTools=' + JSON.stringify(local) },
  platform: 'node',
  format: 'esm',
  target: 'node24',
  bundle: true,
  write: false,
  legalComments: 'inline',
})
fs.writeFileSync(desktop + '/main.js', outputFiles[0].contents)
fs.writeFileSync(desktop + '/Studio.html', page(await studio('src/desktop.js'), read('src/export.css')))
fs.writeFileSync(
  desktop + '/package.json',
  pretty({ name: 'kanadeus', productName: 'Kanadeus', version: pkg.version, type: 'module', main: 'main.js' })
)
for (const file of [...notices, 'ARTWORK.md']) fs.copyFileSync(file, desktop + '/' + file)
