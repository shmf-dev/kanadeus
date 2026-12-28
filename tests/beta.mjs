// Point at a freshly extracted beta. Keep all user data outside the release.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { execFile, spawnSync } from 'node:child_process'
import { promisify } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'
import { checkStorage } from './storage.mjs'
import { configuredPort } from '../local/server.mjs'
import { initial, orderFrom, bundle, digest } from '../src/project.js'
import { chromium } from 'playwright-core'
import { createCanvas } from '@napi-rs/canvas'
const root = path.resolve(process.argv[2] || (process.platform === 'linux' ? 'dist/linux' : 'dist/windows'))
const notices = ['LICENSE', 'NOTICE', 'IKI-LICENSE.txt']
const linux = fs.existsSync(path.join(root, 'start-kanadeus.sh'))
const launcher = linux ? 'start-kanadeus.sh' : 'Start Kanadeus.cmd'
assert.deepEqual(
  fs
    .readdirSync(root)
    .filter((s) => s !== 'library')
    .sort(),
  [...notices, 'ARTWORK.md', 'START HERE.txt', launcher, 'Studio.html', 'start.mjs'].sort()
)
// Review the delivery itself. This works against a fresh extraction as well
// as the output directory and needs no source or media from a client order.
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8')
const pageSource = read('Studio.html')
const url = (name) => pathToFileURL(path.join(root, name)).href
for (const other of ['Start Kanadeus.cmd', 'start-kanadeus.sh'])
  assert.equal(pageSource.includes(other), other === launcher, 'The studio must name the launcher in this package')
const { serve, agentTools: libraryKit } = await import(url('start.mjs'))
for (const [setting, port] of [[undefined, 4317], ['', 4317], ['0', 0], ['65535', 65535]])
  assert.equal(configuredPort(setting), port)
console.log('PASS · absent and empty port settings use the default, zero requests a free port')
const resource = pageSource.match(/<script id="resources" type="application\/json">([^<]+)<\/script>/)
assert.ok(resource, 'Missing offline resources')
const media = JSON.parse(resource[1])
assert.deepEqual(Object.keys(media), ['starter', 'lesson'])
const offline = media.starter
const skill = 'skills/kanadeus/SKILL.md'
for (const kit of [offline, libraryKit]) {
  assert.match(kit[skill], /^---\nname: kanadeus\n/)
  assert.ok(kit['skills/kanadeus/agents/openai.yaml'].includes('$kanadeus '))
  for (const file of ['AGENTS.md', 'CLAUDE.md', 'RUN.md']) {
    assert.ok(kit[file].includes(skill), file + ' must point to the bundled skill')
  }
  const commands = Object.keys(JSON.parse(kit['package.json']).scripts)
  assert.deepEqual(commands.filter((name) => name.startsWith('agent:')), ['agent:preview'])
}
// Keep Kanade's terms with the lesson and the software licenses with the tools.
for (const name of [...notices, 'ARTWORK.md']) {
  const original = fs.readFileSync(path.resolve(import.meta.dirname, '..', name), 'utf8').replaceAll('\r\n', '\n')
  assert.equal(read(name).replaceAll('\r\n', '\n'), original)
  assert.ok(pageSource.includes(original), 'Missing desktop notice ' + name)
  if (name === 'ARTWORK.md') assert.ok(!Object.hasOwn(offline, name))
  else assert.equal(offline[name], original)
}
for (const page of ['src/page.html', 'src/playback.html']) {
  assert.ok(offline[page].includes(offline.LICENSE) && offline[page].includes(offline.NOTICE))
}
assert.equal(JSON.parse(offline['package.json']).license, 'Apache-2.0')
assert.equal(JSON.parse(offline['package-lock.json']).packages[''].license, 'Apache-2.0')
assert.deepEqual(Object.keys(media.lesson), ['poster', 'film'])
assert.match(media.lesson.poster, /^data:image\/jpeg;base64,/)
assert.match(media.lesson.film, /^data:video\/mp4;base64,/)
assert.deepEqual(
  Object.keys(libraryKit).sort(),
  [...Object.keys(offline), 'studio.mjs', 'write.mjs'].sort()
)
for (const [name, body] of Object.entries(offline)) {
  assert.doesNotMatch(
    name,
    /^(examples|checks|library|commissions)\/|\.(?:png|iki|kanadeus|jpg|mp4|zip)$/i
  )
  if (name === 'START.md') continue
  const expected =
    name === 'README.md' ? body.replace(offline['START.md'], () => libraryKit['START.md']) : body
  assert.ok(libraryKit[name] === expected, 'Unexpected library difference in ' + name)
}
assert.ok(offline['src/studio.js'].includes('viewing size'))
assert.match(offline['START.md'], /Copy agent request.*manual setup.*npm ci --ignore-scripts/)
assert.match(offline['START.md'], /Artist self-review · recommended for beginners[\s\S]*Import take[\s\S]*Check with me · guided steps only/)
assert.ok(offline['tools/watch.mjs'] && offline['tools/travel.mjs'])
assert.equal(JSON.parse(offline['package-lock.json']).name, JSON.parse(offline['package.json']).name)
console.log('PASS · public package, lesson media and matching commission tools')
const library = fs.mkdtempSync(path.join(path.dirname(root), 'beta-qa-'))
console.log(library)
await checkStorage(library)
if (process.platform === 'win32' && !linux) {
  const cmd = spawnSync(
    'cmd.exe',
    ['/d', '/c', 'Start Kanadeus.cmd'].map((s, i) => (i === 2 ? '"' + s + '"' : s)),
    {
      cwd: root,
      windowsHide: true,
      windowsVerbatimArguments: true,
      encoding: 'utf8',
      input: '\n',
      timeout: 6000,
      env: { ...process.env, PATH: process.env.SystemRoot + '\\System32' },
    }
  )
  assert.equal(cmd.status, 1, cmd.stderr)
  assert.match(cmd.stdout, /Install Node.js 24/)
}
// Put a stand-in first on the PATH, such as an older Node.js or a browser.
const runLauncher = (command, body, env = {}) => {
  const bin = fs.mkdtempSync(path.join(library, 'bin-'))
  fs.writeFileSync(path.join(bin, command), '#!/bin/sh\n' + body + '\n', { mode: 0o755 })
  return promisify(execFile)(path.join(root, launcher), {
    env: { ...process.env, DISPLAY: '', WAYLAND_DISPLAY: '', ...env, PATH: bin + ':' + process.env.PATH },
    timeout: 7000,
  })
}
if (process.platform === 'linux' && linux) {
  const older = `[ "$1" = -e ] || exit 0
exec "$NODE" -e "Object.defineProperty(process, 'versions', { value: { node: '22.0.0' } }); $2"`
  await assert.rejects(runLauncher('node', older, { NODE: process.execPath }), e =>
    e.code === 1 && /Install Node.js 24/.test(e.stdout))
  await assert.rejects(runLauncher('notify-send', 'exit 0', {
    DISPLAY: ':0', KANADEUS_NO_OPEN: '', KANADEUS_TERMINAL_TRIED: '1',
  }), e => e.code === 1 && /Open a terminal/.test(e.stderr))
  // Isolate PATH so no desktop application can run during a headless test.
  const folder = path.join(library, 'Linux launcher with spaces')
  fs.mkdirSync(folder)
  const script = path.join(folder, launcher)
  fs.copyFileSync(path.join(root, launcher), script)
  for (const util of ['readlink', 'dirname'])
    fs.symlinkSync('/usr/bin/' + util, path.join(folder, util))
  const graphical = () => promisify(execFile)(script, [], {
    env: { DISPLAY: ':0', PATH: folder }, timeout: 3000,
  })
  await assert.rejects(graphical(), e => e.code === 1 && /Open a terminal/.test(e.stderr))
  for (const [name, flag] of [['xfce4-terminal', '-x'], ['gnome-terminal', '--']]) {
    fs.writeFileSync(path.join(folder, name), '#!/bin/sh\necho "$#|$1|$2"\n', { mode: 0o755 })
    assert.equal((await graphical()).stdout.trim(), '2|' + flag + '|' + script)
  }
  console.log('PASS · graphical launcher keeps spaced paths intact and stops if no terminal is available')
}
const channel = process.argv[3] || 'chrome'
assert.ok(['chrome', 'msedge'].includes(channel), 'Choose chrome or msedge')
// The kit's review tools read the same variable. An explicit channel wins.
const executablePath = !process.argv[3] && process.env.KANADEUS_BROWSER
const browser = await chromium.launch({
  ...(executablePath ? { executablePath } : { channel }),
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
console.log(executablePath || channel, browser.version())
const errors = []
let server
const art = createCanvas(512, 640)
const g = art.getContext('2d')
g.fillStyle = '#b86745'
g.fillRect(90, 100, 332, 450)
const png = art.toBuffer('image/png')
const fixture = { name: 'Test shape.png', buffer: png, mimeType: 'image/png' }
async function open(location, width, height, tabs, hasArtwork = false) {
  const p = tabs ? await tabs.newPage() : await browser.newPage({
    viewport: { width, height },
    acceptDownloads: true,
    reducedMotion: 'reduce',
  })
  p.setDefaultTimeout(7500)
  p.on('pageerror', (e) => {
    console.log(e.message)
    errors.push(e.message)
  })
  p.on('request', (r) => {
    if (/^https?:/.test(r.url()) && new URL(r.url()).hostname !== '127.0.0.1') errors.push(r.url())
  })
  p.on('dialog', (d) => d.accept())
  await p.goto(location)
  await p.waitForSelector('body[data-ready]')
  assert.equal(await p.isVisible('#sampleAction'), false)
  assert.equal(await p.isVisible('#meet'), !hasArtwork)
  return p
}
async function download(p, fn, expectedName) {
  const [d] = await Promise.all([p.waitForEvent('download'), fn()])
  if (expectedName) assert.equal(d.suggestedFilename(), expectedName)
  return fs.readFileSync(await d.path())
}
async function checkFork(client, readJSON) {
  // A valid project can still fail to display. Keep its predecessor attached.
  const original = client.url()
  const backup = await download(client, () => client.click('#save'))
  await client.evaluate(() => {
    const still = document.querySelector('#still')
    const decode = still.decode.bind(still)
    still.decode = async () => {
      still.decode = decode
      throw Error('Simulated display failure')
    }
  })
  await client.setInputFiles('#inputProject', {
    name: 'copy.kanadeus', mimeType: 'application/json', buffer: backup,
  })
  await client.getByText('Simulated display failure').waitFor()
  assert.equal(client.url(), original)
  assert.equal(await client.innerText('#type'), 'Drawing')
  await client.click('#back')
  await client.fill('#direction', 'Leave an unfinished edit')
  await client.waitForFunction(() => document.querySelector('#saveState').textContent === 'Saved in library')
  await client.reload()
  await client.click('#revertBrief')
  await client.waitForSelector('#heading')
  assert.equal(await client.inputValue('#direction'), 'Keep this line, please.')
  assert.equal(await client.innerText('#type'), 'Drawing')
  await client.click('#back')
  await client.fill('#direction', 'Try another pose')
  await client.click('#prepare')
  await client.getByText('Copy request', { exact: true }).waitFor()
  assert.notEqual(client.url(), original)
  assert.equal(readJSON('../state.json').job.page, 'review')
  await client.goto(original)
  await client.reload()
  await client.waitForSelector('#heading')
  assert.equal(await client.innerText('#type'), 'Drawing')
  assert.equal(await client.inputValue('#direction'), 'Keep this line, please.')
  assert.equal(await client.inputValue('#note'), 'Last note on the original')
  console.log('PASS · failed import keeps its library entry and changed briefs leave the prior review intact')
}

async function checkConflict(url) {
  const first = await open(url, 1366, 768)
  await first.click('#close')
  const saved = (page) =>
    page.waitForFunction(() => document.querySelector('#saveState').textContent === 'Saved in library')
  await first.fill('#direction', 'One')
  await saved(first)
  const second = await open(first.url(), 1366, 768)
  await second.fill('#direction', 'Two')
  await saved(second)
  await first.fill('#direction', 'Stale draft')
  await first.waitForFunction(() => document.querySelector('#saveState').textContent.startsWith('Save failed'))
  await first.click('#library')
  await first.getByText(/changed in another tab/).waitFor()
  const row = first.locator('.shelfRow:has(.here)')
  assert.ok(await row.getByText('Rename').isDisabled())
  first.removeAllListeners('dialog')
  first.once('dialog', (d) => d.dismiss())
  await row.locator('.character').click()
  await first.waitForSelector('main:not([inert])', { state: 'attached' })
  assert.equal(await first.inputValue('#direction'), 'Stale draft')
  first.on('dialog', (d) => d.accept())
  await row.locator('.character').click()
  await first.waitForSelector('#modal', { state: 'hidden' })
  assert.equal(await first.inputValue('#direction'), 'Two')
  await first.fill('#direction', 'Three')
  await saved(first)
  await second.reload()
  await second.waitForSelector('body[data-ready]')
  assert.equal(await second.inputValue('#direction'), 'Three')
  await second.click('#library')
  await second.getByText('Rename', { exact: true }).first().click()
  await second.getByLabel('Character name').fill('Not this')
  await second.keyboard.press('Escape')
  assert.equal(await second.locator('.shelfRow').first().getByText('Not this').count(), 0)
  await second.getByText('Rename', { exact: true }).first().click()
  await second.getByLabel('Character name').fill('Mina')
  await second.keyboard.press('Enter')
  await second.locator('.shelfRow strong', { hasText: 'Mina' }).waitFor()
  await second.reload()
  await second.waitForSelector('body[data-ready]')
  await second.click('#library')
  await second.locator('.shelfRow strong', { hasText: 'Mina' }).waitFor()
  console.log('PASS · two-tab conflicts preserve canceled edits and allow explicit recovery')
}

const warnsOnExit = (page) => page.evaluate(() => !dispatchEvent(new Event('beforeunload', { cancelable: true })))

// Studio.html keeps one working copy for every tab of this browser.
async function checkTabs() {
  const tabs = await browser.newContext({ viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce' })
  const tab = (hasArtwork) => open(url('Studio.html'), 1366, 768, tabs, hasArtwork)
  const saved = (page) =>
    page.waitForFunction(() => document.querySelector('#saveState').textContent === 'Draft saved locally')
  const stored = async (hasArtwork) => {
    const page = await tab(hasArtwork)
    const text = await page.inputValue('#direction')
    await page.close()
    return text
  }
  const first = await tab()
  await first.fill('#direction', 'One')
  await saved(first)
  const second = await tab()
  assert.equal(await second.inputValue('#direction'), 'One')
  // Saving twice from the same author must invalidate tabs opened between saves.
  const staleClear = await tab()
  assert.equal(await warnsOnExit(staleClear), false, 'Restored drafts start clean')
  await first.fill('#direction', 'One, continued')
  await saved(first)
  await staleClear.click('#clear')
  await staleClear.waitForSelector('#modal[open]')
  await staleClear.click('#close')
  assert.ok(await warnsOnExit(staleClear), 'The stale copy only exists in this tab')
  assert.equal(await stored(), 'One, continued', 'A stale clear must preserve the second save')
  await staleClear.close()
  await second.fill('#direction', 'Old copy')
  await second.waitForSelector('#modal[open]')
  assert.equal(await stored(), 'One, continued', 'A stale edit must preserve the second save')
  await second.reload()
  await second.waitForSelector('body[data-ready]')
  assert.equal(await second.inputValue('#direction'), 'One, continued')
  for (const text of ['Two', 'Two, continued']) {
    await second.fill('#direction', text)
    await saved(second)
  }
  await first.fill('#direction', 'Stale draft')
  await first.waitForFunction(() => !/^Saving/.test(document.querySelector('#saveState').textContent))
  assert.equal(await stored(), 'Two, continued', 'A stale tab must not replace a newer copy')
  assert.equal(await first.innerText('#modalTitle'), 'Another tab has a newer copy')
  assert.equal(await first.innerText('#saveState'), 'Session only')
  const backup = await download(first, () => first.locator('#content').getByText('Save project file', { exact: true }).click())
  assert.ok(backup.includes('Stale draft'))
  await first.click('#close')
  assert.equal(await first.inputValue('#direction'), 'Stale draft')
  // Resuming is the client's explicit choice to replace the other copy.
  first.removeAllListeners('dialog')
  first.once('dialog', d => d.dismiss())
  await first.click('#clear')
  assert.equal(await stored(), 'Two, continued')
  first.on('dialog', d => d.accept())
  await first.click('#clear')
  await saved(first)
  assert.equal(await stored(), 'Stale draft')
  assert.equal(await warnsOnExit(first), false, 'A confirmed save clears the warning')
  await second.click('#clear')
  await second.waitForSelector('#modal[open]')
  assert.equal(await stored(), 'Stale draft', 'Clearing a stale tab must not delete a newer copy')
  const older = await tab()
  const cleared = await tab()
  await first.click('#clear')
  await first.waitForFunction(() => document.querySelector('#saveState').textContent === 'Session only')
  await cleared.click('#clear')
  await cleared.waitForSelector('#modal[open]')
  assert.ok(await warnsOnExit(cleared), 'Another tab deleted this unedited copy')
  await cleared.close()
  await older.fill('#direction', 'Still working')
  await older.waitForSelector('#modal[open]')
  assert.equal(await older.innerText('#modalTitle'), 'Another tab cleared the local copy')
  assert.doesNotMatch(await older.innerText('#content'), /Reload/)
  assert.equal(await stored(), '')
  assert.ok(await warnsOnExit(older), 'Warn before losing unsaved edits')
  const rescued = await download(older, () => older.locator('#content button.primary').click())
  assert.ok(rescued.includes('Still working'))
  assert.ok(await warnsOnExit(older), 'Starting an export cannot confirm a save')
  await older.click('#close')
  await older.fill('#direction', 'After backup')
  assert.ok(await warnsOnExit(older))
  // Let a user finish copying the brief before showing a pending conflict.
  await first.click('#clear')
  await saved(first)
  const interrupted = await tab()
  await interrupted.setInputFiles('#inputArt', fixture)
  await interrupted.waitForSelector('#loaded')
  await saved(interrupted)
  await first.reload()
  await first.waitForSelector('body[data-ready]')
  await first.fill('#direction', 'Latest brief')
  await saved(first)
  await interrupted.click('#prepare')
  await interrupted.waitForSelector('#modal[open] .handoffAction')
  await interrupted.waitForFunction(() => document.querySelector('#saveState').textContent === 'Session only')
  assert.ok(await interrupted.isVisible('.handoffAction'))
  await interrupted.click('#close')
  await interrupted.waitForSelector('#modal[open]')
  assert.equal(await interrupted.innerText('#modalTitle'), 'Another tab has a newer copy')
  assert.equal(await stored(true), 'Latest brief')
  // A failed clear must leave autosave enabled and the previous copy intact.
  const abortNextClear = () => first.evaluate(() => {
    const remove = IDBObjectStore.prototype.delete
    IDBObjectStore.prototype.delete = function () {
      IDBObjectStore.prototype.delete = remove
      this.transaction.abort()
    }
  })
  await abortNextClear()
  await first.click('#clear')
  await first.waitForSelector('#toast:visible')
  assert.equal(await first.innerText('#clear'), 'Clear local copy')
  assert.equal(await first.innerText('#saveState'), 'Draft saved locally')
  assert.equal(await warnsOnExit(first), false)
  assert.equal(await stored(true), 'Latest brief')
  // Trigger clear in the same turn as the edit, before the autosave timer can fire.
  await abortNextClear()
  await first.evaluate(() => {
    const field = document.querySelector('#direction')
    field.value = 'Pending edit'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    document.querySelector('#clear').click()
  })
  await first.waitForFunction(() => document.querySelector('#saveState').textContent.startsWith('Unsaved'))
  await first.evaluate(() => dispatchEvent(new Event('pagehide')))
  await delay(400)
  assert.equal(await first.innerText('#saveState'), 'Unsaved · Save project file')
  assert.ok(await warnsOnExit(first))
  assert.equal(await first.inputValue('#direction'), 'Pending edit')
  assert.equal(await stored(true), 'Latest brief')
  await first.fill('#direction', 'After failed clear')
  await saved(first)
  assert.equal(await warnsOnExit(first), false)
  assert.equal(await stored(true), 'After failed clear')
  console.log('PASS · a failed clear distinguishes saved and pending drafts and the next edit recovers')
  await tabs.close()
  console.log('PASS · a second tab cannot silently replace the offline working copy')
}

async function onScreen(p, selector) {
  const b = p.locator(selector)
  await b.waitFor()
  assert.ok(
    await b.evaluate((el) => {
      const { top, bottom, left, width } = el.getBoundingClientRect()
      return (
        top >= 0 &&
        bottom <= innerHeight &&
        el.contains(document.elementFromPoint(left + width / 2, (top + bottom) / 2))
      )
    }),
    selector + ' should be reachable without scrolling'
  )
}
async function visit(p, compact) {
  const shot = async (name) => {
    assert.ok(
      await p.evaluate(() =>
        [document.documentElement, ...document.querySelectorAll('dialog[open]')].every(
          (el) => el.scrollWidth <= el.clientWidth + 1
        )
      )
    )
    await p.screenshot({ path: path.join(library, (compact ? 'compact-' : '') + name + '.png') })
  }
  const go = () => p.click('#lesson .advance')
  await shot('start')
  await p.fill('#direction', 'Keep this line, please.')
  await p.click('#meet')
  await p.waitForFunction(() => document.querySelector('#lesson video').readyState >= 2)
  await p.evaluate(() => {
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(new File(['not a PNG'], 'drop.png', { type: 'image/png' }))
    document.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true }))
  })
  assert.equal(await p.isVisible('#toast'), false, 'Ignore file drops during the lesson')
  await shot('welcome')
  await go()
  await p.waitForFunction(() => document.querySelector('#lesson video').currentTime > 0.25)
  if (compact) await go()
  await p.waitForSelector('#lesson .leftEar')
  assert.equal(await p.isVisible('#lesson .advance'), false)
  assert.equal(await p.innerText('#lessonTitle'), 'Pin a detail')
  await shot('pin')
  await p.click(compact ? '.leftEar' : '.rightEar')
  assert.ok(await p.isVisible('#lesson .marker'))
  await go()
  await shot('note')
  await go()
  await p.waitForFunction(
    () =>
      document.querySelector('#lesson').classList.contains('comparing') &&
      document.querySelector('#lesson video').currentTime > 0.15
  )
  await p.click('#lesson .beats button:last-child')
  await p.waitForFunction(
    () =>
      !document.querySelector('#lesson .earDetail').hidden &&
      Math.floor(document.querySelector('#lesson video').currentTime * 60) === 95
  )
  assert.match(await p.getAttribute('#lesson .earDetail', 'aria-label'), /left ear/)
  await p.click('#lesson .beats button:first-child')
  await p.waitForFunction(
    () =>
      !document.querySelector('#lesson .earDetail').hidden &&
      Math.floor(document.querySelector('#lesson video').currentTime * 60) === 56
  )
  assert.match(await p.getAttribute('#lesson .earDetail', 'aria-label'), /pen/)
  assert.equal(await p.getAttribute('#lesson .beats button:first-child', 'aria-pressed'), 'true')
  assert.ok(await p.isHidden('#lesson .sound'))
  const [first, second] = await p.locator('#lesson .beats button').evaluateAll(
    buttons => buttons.map(b => b.getBoundingClientRect().toJSON())
  )
  assert.ok(second.left - first.right >= 6, 'Knock controls must not overlap')
  await shot('compare')
  assert.equal(await p.innerText('#lesson .listen'), 'Replay')
  await p.evaluate(() => {
    const video = document.querySelector('#lesson video')
    video.addEventListener('play', () => { video.dataset.resumedAt = video.currentTime }, { once: true })
  })
  await p.click('#lesson .listen')
  assert.equal(await p.isVisible('#lesson .earDetail'), false)
  assert.equal(await p.locator('.beats [aria-pressed=true]').count(), 0)
  await p.waitForSelector('#lesson video[data-resumed-at]')
  assert.ok(Number(await p.getAttribute('#lesson video', 'data-resumed-at')) < 0.25)
  await go()
  assert.equal(await p.innerText('#lessonTitle'), 'Your turn')
  assert.match(await p.innerText('#lesson .spoken'), /first commission.*Artist self-review.*drawing and moving rig/)
  assert.match(await p.innerText('#lesson .spoken'), compact ? /Copy request/ : /Copy agent request/)
  assert.match(await p.innerText('#lesson .coaching'), compact ? /PC library/ : /ZIP[\s\S]*(Start Kanadeus.cmd|start-kanadeus.sh)/)
  await shot('your-turn')
  await p.click('#lesson .setupAgent')
  await p.waitForSelector('#lesson', { state: 'hidden' })
  assert.match(await p.innerText('#content'), compact ? /Copy request/ : /Copy agent request/)
  const diagram = p.getByRole('img', { name: /PNG and brief.*layers and rig/ })
  assert.ok(await diagram.isVisible())
  await shot('setup')
  await p.click('#close')
  assert.equal(await p.inputValue('#direction'), 'Keep this line, please.')
  assert.match(await p.innerText('#pick'), /permission to adapt/)
  assert.match(await p.innerText('.tile:first-child'), /from scratch.*reference/)
  await p.click('#expectations')
  assert.match(await p.innerText('#content'), /Redraw.*Keep pixels.*Iki rigs.*credit.*provider/s)
  await shot('expectations')
  await p.click('#close')
  assert.equal(await p.inputValue('#direction'), 'Keep this line, please.')
  assert.equal(await p.inputValue('#workflow'), 'one-shot')
  assert.equal(await p.inputValue('#frame'), 'source')
  assert.match(await p.innerText('#firstResult'), /Recommended for beginners.*Drawing and rig/)
  assert.equal(await p.isVisible('#seeStages'), false)
  await p.selectOption('#workflow', 'studio')
  assert.match(await p.innerText('#firstResult'), /motion at step 5/)
  await p.click('#seeStages')
  assert.equal(await p.locator('#content ol li').count(), 10)
  assert.match(await p.innerText('#content li:nth-child(5)'), /First motion/)
  await shot('route')
  await p.click('#close')
  assert.equal(await p.isChecked('[value=redraw]'), true)
  assert.equal(await p.locator('.tile').last().isVisible(), false)
  await p.click('#experiments summary')
  await p.locator('.tile').last().click()
  await p.click('#experiments summary')
  assert.ok(await p.isVisible('#pixelState'))
  assert.equal(await p.isVisible('#pixelHelp'), true)
  assert.equal(await p.isDisabled('#chibi'), true)
  assert.match(await p.innerText('#firstResult'), /motion at step 4/)
  assert.match(await p.innerText('#seeStages'), /9 stages/)
  await shot('experimental')
  if (compact)
    await p.waitForFunction(
      () => document.querySelector('#saveState').textContent === 'Saved in library'
    )
  await p.locator('.tile').first().click()
  assert.equal(await p.isVisible('#pixelHelp'), false)
}
try {
  const p = await open(url('Studio.html'), 1366, 768)
  await visit(p, false)
  await p.setInputFiles('#inputArt', fixture)
  await p.click('#experiments summary')
  await p.locator('.tile').last().click()
  await onScreen(p, '#prepare')
  await p.click('#prepare')
  await onScreen(p, '.handoffAction button.primary')
  await onScreen(p, '.handoffAction button.secondary')
  assert.match(await p.innerText('#content'), /Keep pixels \(Experimental\)/)
  assert.match(await p.innerText('#content'), /first reply is a plan/)
  assert.match(await p.innerText('#content'), /does not cap charges/)
  assert.match(await p.inputValue('[aria-label="Agent instructions"]'), /Keep pixels \(Experimental\).*seams/)
  // Even with clipboard access denied, the client can select and copy the setup request.
  await p.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))
  await p.click('.handoffAction button.secondary')
  const prompt = p.locator('[aria-label="ZIP request for agent"]')
  await prompt.waitFor()
  assert.match(await prompt.inputValue(), /brief.txt.*ask me before running `npm ci --ignore-scripts/)
  assert.ok(await prompt.evaluate((el) => el.selectionStart === 0 && el.selectionEnd === el.value.length))
  await p.locator('#content details[open] summary').first().click()
  const zip = await download(p, () => p.getByText('Download kit and brief', { exact: true }).click())
  assert.ok(
    zip.includes(png) &&
      notices.every((name) => zip.includes(offline[name])) &&
      zip.includes(skill) &&
      zip.includes('tools/rig.mjs') &&
      !zip.includes('examples/') &&
      !zip.includes('src/paint.js')
  )
  await p.click('#close')
  const saved = await download(p, () => p.click('#save'))
  assert.match(await p.innerText('#toast'), /Download started.*\.kanadeus/)
  await p.reload()
  await p.waitForSelector('body[data-ready]')
  await p.setInputFiles('#inputProject', {
    name: 'Offline.kanadeus',
    mimeType: 'application/json',
    buffer: saved,
  })
  await p.waitForSelector('#heading')
  assert.equal(await p.innerText('#heading'), 'Art director')
  await p.click('#back')
  assert.equal(await p.isChecked('[value=cutout]'), true)
  assert.equal(await p.inputValue('#workflow'), 'studio')
  assert.equal(await p.innerText('#prepareLabel'), 'Return to review')
  await p.fill('#direction', 'A new idea')
  assert.equal(await p.innerText('#prepareLabel'), 'Prepare brief')
  await p.fill('#direction', 'Keep this line, please.')
  assert.equal(await p.innerText('#prepareLabel'), 'Return to review')
  const canLeave = () => p.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })))
  assert.equal(await canLeave(), false, 'A pending offline draft should warn on exit')
  await p.waitForFunction(() => document.querySelector('#saveState').textContent === 'Draft saved locally')
  assert.equal(await canLeave(), true)
  assert.ok(await p.isVisible('#pixelHelp'))
  assert.ok(await p.locator('.tile').last().isVisible())
  console.log('PASS · offline lesson, two takes, pin, saved brief, cutout handoff, project reopening')
  // A damaged draft should never hide the desk or get overwritten at boot.
  await p.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('kanadeus-studio-studio')
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    const tx = db.transaction('work', 'readwrite')
    tx.objectStore('work').put({ format: 'kanadeus-1', page: 'review' }, 'last')
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve
      tx.onabort = reject
    })
    db.close()
  })
  for (let attempt = 0; attempt < 2; attempt++) {
    await p.reload()
    await p.waitForSelector('body[data-ready]')
    assert.equal(await p.innerText('#modalTitle'), 'Could not restore the local copy')
    await p.click('#close')
    await p.fill('#direction', 'Do not overwrite a broken draft')
    assert.equal(await p.innerText('#saveState'), 'Session only')
  }
  await p.setInputFiles('#inputProject', {
    name: 'Backup.kanadeus',
    mimeType: 'application/json',
    buffer: saved,
  })
  await p.waitForSelector('#heading')
  await p.close()
  console.log('PASS · damaged offline draft preserved and backup opened')
  await checkTabs()
  const single = await open(url('Studio.html'), 1366, 768)
  await single.evaluate(() => {
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(new File(['{}'], 'example.iki'))
    document.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer }))
  })
  await single.waitForSelector('#toast:visible')
  assert.match(await single.innerText('#toast'), /Open project.*\.kanadeus.*Import take/)
  await single.reload()
  await single.waitForSelector('body[data-ready]')
  await single.setInputFiles('#inputArt', fixture)
  await single.waitForSelector('#loaded')
  await onScreen(single, '#options summary')
  await single.screenshot({ path: path.join(library, 'loaded.png') })
  for (const [width, height] of [[1440, 900], [1280, 720], [1024, 600], [960, 540]]) {
    await single.setViewportSize({ width, height })
    await onScreen(single, '#workflow')
    assert.ok(await single.evaluate(() =>
      document.querySelector('#options summary').getBoundingClientRect().bottom <=
      document.querySelector('.prepareBar').getBoundingClientRect().top
    ), 'Settings must clear the footer even when scrolling is needed')
  }
  await single.setViewportSize({ width: 1366, height: 768 })
  assert.equal(await single.inputValue('#workflow'), 'one-shot')
  assert.equal(await single.inputValue('#frame'), 'source')
  assert.equal(await single.inputValue('#parts'), '48')
  assert.match(await single.innerText('#firstResult'), /Recommended for beginners/)
  assert.equal(await single.isVisible('#seeStages'), false)
  await single.click('#options summary')
  await single.selectOption('#frame', 'portrait')
  assert.match(await single.innerText('#preset'), /Portrait/)
  await single.selectOption('#frame', 'source')
  await single.waitForFunction(() =>
    document.querySelector('#parts').getBoundingClientRect().bottom <=
    document.querySelector('.prepareBar').getBoundingClientRect().top
  )
  await single.fill('#direction', 'Let the hair settle. '.repeat(18))
  await onScreen(single, '#prepare')
  await single.click('#prepare')
  const request = await single.inputValue('[aria-label="Agent instructions"]')
  assert.match(await single.innerText('.handoffCard'), /PNG guides a new drawing/)
  assert.match(request, /Keep the entire reference\.png frame/)
  assert.doesNotMatch(request, /Head and shoulders\./)
  // A local agent can get this job from a ZIP or as a plain-text prompt.
  const kit = path.join(library, 'plain agent')
  for (const [name, body] of Object.entries(offline)) {
    const file = path.join(kit, name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, body)
  }
  fs.writeFileSync(path.join(kit, 'brief.txt'), request)
  fs.writeFileSync(path.join(kit, 'commission.json'), JSON.stringify({
    frame: 'source', parts: 48, direction: await single.inputValue('#direction'),
  }))
  const cli = spawnSync(process.execPath, ['tools/brief.mjs', '--emit'], { cwd: kit, encoding: 'utf8' })
  assert.equal(cli.status, 0, cli.stderr)
  assert.ok(request.includes(skill), 'The brief must point to the bundled skill')
  assert.match(request, /tools\/layers\.mjs.*\.layers\.json.*\.iki rig/)
  assert.ok(cli.stdout.startsWith(request), 'Command-line brief diverged from the ZIP handoff')
  assert.match(cli.stdout, /Read brief\.txt and START\.md/)
  await onScreen(single, '.handoffAction button.primary')
  await onScreen(single, '.handoffAction button.secondary')
  assert.equal(
    await single.evaluate(
      () =>
        document.querySelector('.handoffSteps').getBoundingClientRect().bottom <=
        document.querySelector('.handoffAction').getBoundingClientRect().top
    ),
    true,
    'Last step is behind the download bar'
  )
  await single.screenshot({ path: path.join(library, 'first-brief.png') })
  await single.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (text) => { window.copied = text } },
    })
  })
  await single.click('.handoffAction button.secondary')
  assert.equal(
    await single.evaluate(() => window.copied),
    await single.inputValue('[aria-label="ZIP request for agent"]')
  )
  await single.click('#close')
  assert.match(await single.innerText('#summary'), /Import take.*\.layers\.json.*\.iki.*together/)
  await single.setInputFiles('#inputProof', [fixture, { ...fixture, name: 'second.png' }])
  await single.waitForSelector('#toast:visible')
  assert.match(await single.innerText('#toast'), /one drawing and one rig/)
  assert.equal(await single.innerText('#type'), 'Original')
  await single.setInputFiles('#inputProof', { ...fixture, name: 'kit.zip' })
  await single.waitForFunction(() => document.querySelector('#toast').textContent.includes('.layers.json'))
  assert.equal(await single.innerText('#type'), 'Original')
  await single.setInputFiles('#inputProof', fixture)
  await single.waitForFunction(() => document.querySelector('#type').textContent === 'Drawing')
  assert.match(await single.innerText('#summary'), /Import take again.*\.iki/)
  // The comparison toolbar can reflow the canvas after the first paint.
  // Measure on the exact event that creates the pin, before the note opens.
  await single.locator('#art').evaluate((el) =>
    el.addEventListener(
      'pointerup',
      () => {
        window.pinnedHeight = Math.round(el.getBoundingClientRect().height)
      },
      { once: true, capture: true }
    )
  )
  await single.click('#art')
  const viewingHeight = await single.evaluate(() => window.pinnedHeight)
  assert.ok(viewingHeight > 0, 'Measure a visible portrait at pin time')
  await single.waitForSelector('#pin:visible')
  await onScreen(single, '#note')
  await onScreen(single, '#post')
  assert.ok(
    await single.evaluate(() => {
      const pin = document.querySelector('#pin'),
        r = pin.getBoundingClientRect(),
        a = document.querySelector('#art').getBoundingClientRect()
      const x = a.left + (a.width * parseFloat(pin.style.left)) / 100,
        y = a.top + (a.height * parseFloat(pin.style.top)) / 100
      return Math.hypot(r.x + r.width / 2 - x, r.y + r.height / 2 - y) > 28
    }),
    'The note number must leave the marked detail visible'
  )
  await single.fill('#note', 'Fix the seam at the shoulder.')
  await single.click('#post')
  assert.equal(await single.innerText('#brief'), 'Return with notes')
  await single.click('#download')
  const notesZip = await download(single, () => single.getByText('Save notes and pins (.zip)').click())
  assert.ok(notesZip.includes('Notes.txt') && notesZip.includes('feedback/pin-1.png'))
  assert.ok(notesZip.includes('Fix the seam at the shoulder.'))
  assert.ok(notesZip.includes(Buffer.from('89504e470d0a1a0a', 'hex')))
  await single.click('#close')
  await single.click('#brief')
  assert.ok(await single.isHidden('#content blockquote'))
  await onScreen(single, '#content .proofNote')
  await single.getByText('Read full direction').click()
  await onScreen(single, '#content blockquote')
  assert.equal(await single.innerText('#content blockquote'), 'Let the hair settle. '.repeat(18).trim())
  assert.match(await single.innerText('#content .proofNote'), /Fix the seam at the shoulder/)
  assert.match(await single.innerText('#content'), /same work folder/)
  assert.doesNotMatch(await single.innerText('#content'), /npm ci|new folder/)
  const update = (await single.inputValue('[aria-label="ZIP request for agent"]')).match(/updates\/[a-f0-9]{12}/)[0]
  const repair = await download(
    single,
    () => single.getByText('Download repair brief', { exact: true }).click(),
    'Kanadeus-Test-shape-repair-' + update.split('/')[1] + '.zip'
  )
  assert.ok(repair.includes('--update ' + update))
  assert.ok(repair.includes(update + '/brief.txt') && repair.includes(update + '/feedback/pin-1.png'))
  assert.ok((await single.innerText('.handoffSteps')).includes(update.replace('/', '\\')))
  assert.ok(
    repair.includes('Fix the seam at the shoulder.') &&
      repair.includes('Follow-up assignment') &&
      repair.includes('feedback/pin-1.png') &&
      !repair.includes('tools/rig.mjs')
  )
  assert.equal(
    Number(repair.toString().match(/"viewHeight":(\d+)/)?.[1]),
    viewingHeight,
    'Pass the full, unzoomed height to the repair artist'
  )
  await single.click('#close')
  await single.fill('#note', 'Keep the collar attached too.')
  await single.click('#post')
  await single.setInputFiles('#inputProof', { ...fixture, name: 'Revised.png' })
  await single.waitForFunction(() => document.querySelector('#notes').textContent.includes('Earlier note'))
  assert.equal(await single.innerText('#brief'), 'Return with notes')
  assert.doesNotMatch(await single.locator('.entry').filter({hasText:'collar'}).innerText(), /Earlier note/)
  await single.fill('#note', 'New note for the revised art.')
  await single.click('#brief')
  await single.getByText('Keep note and continue').click()
  await single.waitForSelector('.proofNote')
  assert.equal(await single.locator('.proofNote').count(), 2)
  assert.match(await single.locator('.proofNote').first().innerText(), /New note/)
  assert.match(await single.locator('.proofNote').last().innerText(), /collar/)
  assert.match(await single.inputValue('[aria-label="Agent instructions"]'), /Earlier context only/)
  await single.click('#close')
  await single.click('#guide')
  await single.getByText('Replay Kanade’s lesson').click()
  await single.waitForSelector('#lesson[open]')
  await single.click('#lesson .leave')
  assert.equal(await single.locator('#notes .entry').count(), 3)
  await single.close()
  console.log(
    'PASS · self-review repair reuses existing folder and carries feedback without a second tool kit'
  )
  // A square portrait arrives for a taller original. A pin on the blue line
  // must reach that same line in the artist's preview, even with margins.
  const cropped = await open(url('Studio.html'), 1366, 768)
  await cropped.setInputFiles('#inputArt', fixture)
  await cropped.waitForSelector('#loaded')
  await cropped.click('#plus')
  await cropped.click('#plus')
  const beforePan = await cropped.locator('#art').boundingBox()
  await cropped.press('#sheet', 'Shift+ArrowRight')
  assert.ok((await cropped.locator('#art').boundingBox()).x < beforePan.x)
  assert.doesNotMatch(await cropped.getAttribute('#sheet', 'aria-label'), /pin/)
  await cropped.click('#fit')
  await cropped.click('#prepare')
  await cropped.waitForSelector('#modal[open]')
  await cropped.keyboard.press('Escape')
  await cropped.waitForSelector('#heading:focus')
  const proof = createCanvas(512, 512)
  const line = proof.getContext('2d')
  line.fillStyle = '#2244ff'
  line.fillRect(0, 122, 512, 12)
  await cropped.setInputFiles('#inputProof', {
    ...fixture, name: 'Portrait.png', buffer: proof.toBuffer('image/png'),
  })
  await cropped.waitForFunction(() => document.querySelector('#type').textContent === 'Drawing')
  assert.match(await cropped.innerText('#frameWarning'), /512 × 512.*512 × 640/)
  await cropped.setViewportSize({ width: 960, height: 540 })
  await cropped.press('#sheet', 'ArrowRight')
  await cropped.keyboard.press('Enter')
  await cropped.waitForSelector('#note:focus')
  await onScreen(cropped, '#note')
  await onScreen(cropped, '#post')
  await cropped.setViewportSize({ width: 1366, height: 768 })
  await cropped.click('#hold')
  await cropped.waitForSelector('#crop:visible')
  const original = await cropped.locator('#curtain').boundingBox()
  assert.ok(Math.abs(original.width - original.height) < 1)
  assert.deepEqual(await cropped.locator('#still').boundingBox(), original)
  assert.equal(await cropped.locator('#curtain').evaluate(el => el.style.objectPosition), '0% 0%')
  await cropped.press('#crop', 'End')
  assert.equal(await cropped.locator('#curtain').evaluate(el => el.style.objectPosition), '100% 100%')
  await cropped.click('#hold')
  assert.ok(await cropped.isHidden('#crop'))
  const box = await cropped.locator('#art').boundingBox()
  await cropped.mouse.click(box.x + box.width / 2, box.y + box.height / 2 - box.width / 4)
  await cropped.fill('#note', 'On the blue line')
  await cropped.click('#post')
  await cropped.click('#brief')
  assert.match(await cropped.innerText('.proofNote'), /50%, 25%/)
  const blue = await cropped.locator('.proofNote img').evaluate(async (image) => {
    await image.decode()
    const ctx = document.createElement('canvas').getContext('2d')
    ctx.drawImage(image, 192, 150, 1, 1, 0, 0, 1, 1)
    return ctx.getImageData(0, 0, 1, 1).data[2]
  })
  assert.equal(blue, 255)
  await cropped.close()
  console.log('PASS · portrait feedback retains the exact detail across aspect ratios')
  const local = await serve({ root: path.join(library, 'orders'), port: 0 })
  server = local.server
  const reopen = (home, folder = root, port = server.address().port, flags = []) => promisify(execFile)(process.execPath, [...flags, path.join(folder, 'start.mjs'), '--open'], {
    env: { ...process.env, KANADEUS_NO_OPEN: '1', KANADEUS_HOME: home, KANADEUS_PORT: String(port) },
    windowsHide: true, timeout: 7000,
  })
  if (process.platform === 'linux' && linux) {
    const opened = path.join(library, 'opened.txt')
    await runLauncher('xdg-open', 'echo "$1" > "$OPENED"', {
      OPENED: opened, KANADEUS_NO_OPEN: '', KANADEUS_HOME: path.join(library, 'orders'), KANADEUS_PORT: String(server.address().port),
    })
    for (let i = 0; i < 40 && !fs.existsSync(opened); i++) await delay(50)
    assert.equal(fs.readFileSync(opened, 'utf8').trim(), local.url)
  }
  // npm start has to open the same installation as the launcher beside it.
  const source = path.resolve(import.meta.dirname, '..')
  if (root === path.join(source, 'dist', process.platform === 'linux' ? 'linux' : 'windows')) {
    const { stdout } = await promisify(execFile)(process.execPath, [path.join(source, 'scripts/start.mjs')], {
      env: { ...process.env, KANADEUS_NO_OPEN: '1', KANADEUS_HOME: path.join(library, 'orders'), KANADEUS_PORT: String(server.address().port) },
      windowsHide: true, timeout: 7000,
    })
    assert.match(stdout, /already running/)
  }
  const second = await reopen(path.join(library, 'orders'))
  assert.match(second.stdout, /already running/)
  assert.ok(second.stdout.includes(local.url))
  await assert.rejects(reopen(path.join(library, 'another')), e => e.code === 1 && e.stderr.includes('KANADEUS_PORT'))
  // Node resolves a junction for the module but not for the command line.
  const linked = path.join(library, 'linked')
  fs.symlinkSync(root, linked, 'junction')
  try {
    assert.match((await reopen(path.join(library, 'orders'), linked)).stdout, /already running/, 'Start from a linked folder')
    assert.match((await reopen(path.join(library, 'orders'), linked, undefined, ['--preserve-symlinks-main'])).stdout,
      /already running/, 'Preserving the entry path must still reopen the same library')
  } finally {
    fs.unlinkSync(linked)
  }
  const tools = path.join(library, 'linked tools')
  fs.symlinkSync(path.resolve(import.meta.dirname, '../kit/tools'), tools, 'junction')
  try {
    for (const [file, hint] of [['bundle.mjs', /Run the rig command first/], ['cutout.mjs', /npm run cutout/]]) {
      const cli = spawnSync(process.execPath, [path.join(tools, file), ...(file === 'bundle.mjs' ? [library] : [])],
        { encoding: 'utf8', windowsHide: true })
      assert.equal(cli.status, 1)
      assert.match(cli.stderr, hint)
    }
  } finally {
    fs.unlinkSync(tools)
  }
  for (const invalid of ['"4317"', '  ', '1e3', '65536'])
    await assert.rejects(reopen(path.join(library, 'orders'), root, invalid), e =>
      e.code === 1 && /KANADEUS_PORT.*without quotes/.test(e.stderr) && !e.stderr.includes('    at '))
  console.log('PASS · repeat launch returns to the same installation and refuses a different library')
  const mobile = await open(local.url, 375, 812)
  await visit(mobile, true)
  await mobile.close()
  const client = await open(local.url, 1366, 768)
  await client.waitForSelector('#modal[open] .shelf')
  assert.equal(await client.innerText('#modalTitle'), 'Character library')
  await client.click('.shelf .character')
  await client.waitForSelector('#modal', { state: 'hidden' })
  assert.equal(await client.inputValue('#direction'), 'Keep this line, please.')
  assert.equal(await client.inputValue('#workflow'), 'studio', 'Preserve the saved review choice')
  assert.equal(
    await client.isChecked('[value=redraw]'),
    true,
    'An immediate close after selecting Redraw must restore Redraw'
  )
  await client.click('#library')
  await client.click('#close')
  await client.setInputFiles('#inputArt', fixture)
  await client.click('#prepare')
  await client.getByText('Copy request', { exact: true }).waitFor()
  assert.match(await client.innerText('#content'), /provider/)
  const work = await client.textContent('#content code.workFolder')
  assert.ok(fs.readFileSync(path.join(work, 'reference.png')).equals(png))
  const session = JSON.parse(fs.readFileSync(path.join(work, 'session.json')))
  const result = spawnSync(process.execPath, ['studio.mjs', 'begin', session.ticket], {
    cwd: work,
    encoding: 'utf8',
  })
  assert.equal(result.status, 0, result.stderr)
  assert.doesNotMatch(result.stdout, /Keep pixels \(Experimental\)/)
  assert.ok(!fs.existsSync(path.join(work, 'examples')))
  await client.reload()
  await client.waitForSelector('#heading')
  assert.equal(await client.innerText('#heading'), 'Art director')
  assert.equal(await client.innerText('#phaseIndex'), 'Step 1 of 10')
  // Use the extracted worker to deliver a plan and a small layered painting.
  const readJSON = (name) => JSON.parse(fs.readFileSync(path.join(work, name), 'utf8'))
  function finish(evidence) {
    const { role, ticket, turn } = readJSON('session.json')
    const { job } = readJSON('commission.json')
    const reply = {
      role,
      job,
      turn,
      evidence,
      outcome: 'ready',
      notes: 'Check the outline against the original.',
    }
    fs.writeFileSync(path.join(work, 'reply.json'), '\uFEFF' + JSON.stringify(reply))
    const result = spawnSync(process.execPath, ['studio.mjs', 'finish', ticket, 'reply.json'], {
      cwd: work,
      encoding: 'utf8',
    })
    assert.equal(result.status, 0, result.stderr)
    return ticket
  }
  fs.writeFileSync(path.join(work, 'plan.txt'), 'Keep the test shape in frame.')
  finish(['plan.txt'])
  await client.waitForFunction(() => document.querySelector('#heading').textContent === 'Layer artist')
  assert.equal(await client.innerText('#phaseIndex'), 'Step 2 of 10')
  assert.ok(await client.isVisible('#clock'))
  await client.click('#brief')
  await client.getByText('Copy request', { exact: true }).waitFor()
  await client.click('#close')
  const painting = 'data:image/png;base64,' + png.toString('base64')
  const layers = [{ name: 'base.png', x: 0, y: 0, w: 512, h: 640, png: painting }]
  fs.writeFileSync(
    path.join(work, 'shape.layers.json'),
    JSON.stringify({ format: 'kanadeus-layers-1', painting, layers })
  )
  // Drop only the first receipt. Neither the current view nor the stored
  // project should advance until the same ticket is successfully retried.
  let interrupted = false
  const lateSaves = []
  await client.route('**/api/save', async (route) => {
    const body = route.request().postDataJSON()
    if (!body.receipt) {
      if (body.job.draft) lateSaves.push(body.job.takes.length)
      return route.continue()
    }
    if (interrupted) {
      // A queued input event can finish after the UI locks. Force the
      // pagehide flush while the receipt is still on the wire.
      await client.evaluate(() => {
        const note = document.querySelector('#note')
        note.value = 'Last note on the original'
        note.dispatchEvent(new Event('input', { bubbles: true }))
        window.dispatchEvent(new Event('pagehide'))
      })
      return route.continue()
    }
    interrupted = true
    return route.fulfill({ status: 503, json: { error: 'Test interruption' } })
  })
  const ticket = finish(['shape.layers.json'])
  await client.waitForSelector('#retry')
  assert.ok(interrupted)
  assert.equal(await client.innerText('#heading'), 'Layer artist')
  assert.equal(await client.innerText('#type'), 'Original')
  const before = readJSON('../state.json')
  assert.equal(before.ticket, ticket)
  assert.equal(before.job.takes.length, 0)
  // The stage loads the painting before submitting the receipt. A flush
  // in that interval must also wait until the new take is committed.
  await client.evaluate(() => {
    const still = document.querySelector('#still')
    const decode = still.decode.bind(still)
    still.decode = async () => {
      still.decode = decode
      const note = document.querySelector('#note')
      note.value = 'Note while loading'
      note.dispatchEvent(new Event('input', { bubbles: true }))
      window.dispatchEvent(new Event('pagehide'))
      return decode()
    }
  })
  const noteSaved = client.waitForResponse(
    (response) =>
      response.url().endsWith('/api/save') &&
      response.request().postDataJSON().job.draft === 'Last note on the original'
  )
  await client.click('#retry')
  await client.waitForFunction(() => document.querySelector('#type').textContent === 'Drawing')
  assert.ok((await noteSaved).ok())
  assert.deepEqual(lateSaves, [1], 'Coalesce the draft into one save against the new take')
  const after = readJSON('../state.json')
  assert.equal(after.ticket, null)
  assert.equal(after.job.takes.length, 1)
  assert.equal(after.job.order.history.length, 2)
  assert.equal(after.job.draft, 'Last note on the original')
  assert.equal(after.job.pin.asset, after.job.source.id)
  await client.reload()
  await client.waitForSelector('#heading')
  assert.equal(await client.innerText('#type'), 'Drawing')
  assert.equal(await client.inputValue('#note'), 'Last note on the original')
    await client.getByRole('button', { name: 'Inspect layers' }).click()
    await client.waitForSelector('#modal[open] .inspection')
    assert.equal(await client.innerText('#modalTitle'), '1 painted layer')
    const layer = client.getByRole('searchbox', { name: 'Find a layer' })
    await layer.fill('no match')
    assert.equal(await client.innerText('.isolated strong'), 'No matches')
    await layer.fill('base')
    await client.waitForSelector('.isolated button:enabled')
    assert.equal(await client.innerText('.isolated strong'), 'base.png')
    const layerPng = await download(client, () => client.click('.isolated button'))
    assert.deepEqual([layerPng.readUInt32BE(16), layerPng.readUInt32BE(20)], [512, 640])
    await client.click('#close')
    console.log('PASS · inspect and search registered layers, save full-canvas PNG')
  console.log(
    'PASS · interrupted delivery stays pending, retries once and reopens with the correct take'
  )
  await checkFork(client, readJSON)
  await checkConflict(local.url)
  await checkJourney(local.url, painting, layers)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · local desktop, compact lesson, Redraw request, agent ticket, restored library and no external browser requests'
  )
} finally {
  await browser.close()
  server?.close()
}

// The same on-disk agent protocol drives the PC studio. No provider is involved.
async function checkJourney(url, painting, layers) {
  const p = await open(url, 1366, 810)
  await p.locator('.shelfActions').getByText('New commission').click()
  await p.setInputFiles('#inputArt', fixture)
  await p.waitForSelector('#loaded')
  await p.fill('#direction', 'A little nod after the turn.')
  await p.click('#prepare')
  const folder = await p.innerText('code.workFolder')
  const file = name => path.join(folder, name)
  const read = name => JSON.parse(fs.readFileSync(file(name)))
  const state = () => read('../state.json')
  const run = (ticket, op, ...args) => spawnSync(process.execPath, ['studio.mjs', op, ticket, ...args], {
    cwd: folder, encoding: 'utf8',
  })
  await p.click('.zipOptions > summary')
  assert.ok(await p.locator('.zipOptions').evaluate(el => {
    const rows = [...el.children].map(child => child.getBoundingClientRect())
    return rows.slice(1).every((r, i) => r.top >= rows[i].bottom)
  }))
  await p.click('#close')
  const old = read('session.json').ticket
  fs.writeFileSync(file('sketch.png'), png)
  const assignment = run(old, 'begin').stdout
  assert.match(assignment, /--preview eyes.png --kind detail/)
  assert.match(assignment, /--crop x,y,width,height/)
  assert.match(assignment, /27-joins/)
  assert.match(assignment, /opaque stripe/)
  assert.equal(run(old, 'status', 'Sketch', '--phase', 'paint', '--preview', 'sketch.png', '--kind', 'rough').status, 0)
  await p.waitForSelector('#leavePreview')
  await p.locator('.sample').click()
  assert.equal(await p.getAttribute('#followPreview','aria-pressed'), 'true')
  assert.equal(await p.innerText('.sample small'), 'Rough')
  assert.notEqual(run(old, 'status', 'No image', '--kind', 'rough').status, 0)
  assert.notEqual(run(old, 'status', 'Typo', '--preview', 'sketch.png', '--kind', 'rougher').status, 0)
  for (const crop of ['1,2,3', '0,0,0,5', '10,50,512,640', '1,-1,2,2'])
    assert.notEqual(run(old, 'status', 'Bad crop', '--preview', 'sketch.png', '--crop', crop).status, 0)
  const report = 'requests/' + old + '/progress.json'
  const last = read(report)
  last.previews[0].at -= 181000
  fs.writeFileSync(file(report), JSON.stringify(last))
  assert.match(run(old, 'status', 'Painting').stdout, /--kind detail/)
  const kinds = ['detail','detail','painting','retouch']
  for (const [i,kind] of kinds.entries()) {
    const img = createCanvas(128+i, 100)
    img.getContext('2d').fillRect(0,0,60+i,20)
    fs.writeFileSync(file('study.png'),img.toBuffer('image/png'))
    assert.equal(run(old, 'status', 'Study '+i, '--preview', 'study.png', '--kind', kind).status, 0)
    await p.waitForFunction(i => document.querySelector('#sceneTitle').textContent === 'Study '+i, i)
    assert.equal(await p.isVisible('#comparePreview'), kind !== 'detail')
    if (i === 0) {
      await p.click('#leavePreview')
      assert.ok(await p.isVisible('#followPreview'))
      await p.click('#followPreview')
      await p.waitForSelector('#leavePreview')
    }
  }
  assert.deepEqual(await p.locator('.sample small').allTextContents(), ['Rough','Detail 1','Detail 2','Painting','Retouch'])
  assert.deepEqual(await p.locator('#recentUpdates li').allTextContents(), ['Study 1','Study 2'])
  assert.ok(await p.locator('#milestones').evaluate(el=>el.scrollWidth>el.clientWidth && el.scrollHeight===el.clientHeight))
  await p.click('#earlierSamples')
  await p.locator('.sample').first().click()
  await p.waitForFunction(() => document.querySelector('#sceneTitle').textContent === 'Sketch')
  assert.equal(await p.getAttribute('#followPreview','aria-pressed'), 'false')
  await p.click('#followPreview')
  await p.waitForFunction(() => document.querySelector('#sceneTitle').textContent === 'Study 3')
  assert.equal(await p.getAttribute('#followPreview','aria-pressed'), 'true')
  console.log('PASS · drawing updates, crop labels, paused history, follow recovery and joint review brief')
  assert.equal(state().job.takes.length, 0)
  assert.equal(await p.isVisible('#acceptRig'), false)
  assert.notEqual(run(old, 'status', 'Invalid', '--preview', '../sketch.png').status, 0)
  assert.notEqual(run(old, 'status', 'Invalid', '--preview', 'brief.txt').status, 0)
  await p.click('#cancelRequest')
  await p.waitForSelector('#workbench', { state: 'hidden' })
  assert.notEqual(run(old, 'status', 'Late', '--preview', 'sketch.png').status, 0)
  await p.click('#brief')
  await p.waitForSelector('code.workFolder')
  await p.click('#close')
  const ticket = read('session.json').ticket
  assert.notEqual(ticket, old)
  assert.equal(await p.locator('.sample').count(), 0)
  const worker = (op, ...args) => {
    const r = run(ticket, op, ...args)
    assert.equal(r.status, 0, r.stderr)
  }
  worker('begin')
  assert.notEqual(run(ticket, 'status', 'Bad phase', '--phase', 'made-up').status, 0)
  worker('status', 'Shape', '--phase', 'paint', '--preview', 'sketch.png')
  fs.writeFileSync(file('sketch.png'), 'edited later')
  await p.waitForSelector('#leavePreview')
  assert.equal(await p.getAttribute('#still', 'src'), painting)
  assert.equal(await p.innerText('#phaseIndex'), 'Phase 2 of 5')
  assert.equal(await p.locator('#steps li.done').count(), 1)
  assert.match(await p.innerText('#clockValue'), / \/ 30:00$/)
  // Advance only the fixture's report clock, avoiding a real thirty minute wait.
  const trace = 'requests/' + ticket + '/progress.json'
  const past = read(trace)
  past.at -= 1803000
  fs.writeFileSync(file(trace), JSON.stringify(past))
  worker('pause', 'Check the drawing')
  await p.waitForSelector('#clock.over')
  const frozen = await p.innerText('#clockValue')
  assert.match(frozen, /^30:\d\d \/ 30:00$/)
  assert.ok(!await p.isVisible('#overTarget'))
  assert.equal(await p.innerText('#clockText'), 'Paused')
  await p.reload()
  await p.waitForSelector('#clock.over')
  assert.equal(await p.innerText('#clockValue'), frozen)
  worker('status', 'Preparing the rig', '--phase', 'rig')
  await p.waitForFunction(() => document.querySelector('#detail').textContent === 'Preparing the rig')
  assert.equal(await p.innerText('#phaseIndex'), 'Phase 3 of 5')
  assert.ok(await p.isVisible('#overTarget'))
  await p.waitForFunction(t => document.querySelector('#clockValue').textContent !== t, frozen)
  assert.equal(await p.locator('.sample').count(), 1)
  fs.writeFileSync(file('shape.layers.json'), JSON.stringify({ format: 'kanadeus-layers-1', painting, layers }))
  fs.writeFileSync(file('shape.iki'), JSON.stringify({
    version: 1, name: 'Shape', canvas: { width: 512, height: 640 },
    parameters: [{ id: 'ParamAngleX', name: 'Turn', min: -30, max: 30, default: 0 }],
    textures: [{ source: painting }],
    parts: [{ id: 'base', width: 512, height: 640, order: 0, color: [1, 1, 1, 1],
      transform: { x: 0, y: 0 }, texture: { index: 0, uv: { x: 0, y: 0, width: 1, height: 1 } } }],
  }))
  worker('status', 'Motion test', '--preview', 'shape.iki', '--phase', 'animate')
  await p.waitForSelector('#play')
  assert.equal(await p.innerText('#phaseIndex'), 'Phase 4 of 5')
  assert.equal(await p.getAttribute('#idle', 'aria-pressed'), 'false', 'Respect reduced motion')
  await p.click('#inspectRig')
  assert.equal(await p.locator('#knobs input').count(), 1)
  assert.equal(await p.isDisabled('#gesture'), true)
  assert.equal(await p.isDisabled('#expression'), true)
  assert.ok(!await p.isVisible('#presetRow'))
  const turn = p.locator('[data-control="ParamAngleX"]')
  await turn.press('ArrowRight')
  assert.ok(Number(await turn.inputValue()) > 0)
  // A new preview must wait for the client, even if no further status follows.
  fs.writeFileSync(file('next.iki'), JSON.stringify({ ...read('shape.iki'), name: 'Next' }))
  worker('status', 'Second motion', '--preview', 'next.iki', '--phase', 'review')
  await p.waitForFunction(() => document.querySelectorAll('.sample').length === 3)
  assert.ok(await p.isVisible('#labNotice'))
  assert.ok(Number(await turn.inputValue()) > 0)
  assert.equal(await p.innerText('#sceneTitle'), 'Motion test')
  await p.click('#leaveLab')
  await p.waitForFunction(() => document.querySelector('#sceneTitle').textContent === 'Second motion')
  await p.click('#inspectRig')
  await p.click('#resetPose')
  assert.equal(await turn.inputValue(), '0')
  assert.equal(state().job.takes.length, 0)
  worker('finish', 'shape.layers.json', 'shape.iki')
  await p.waitForFunction(() => document.querySelector('#progress').dataset.state === 'ready')
  assert.equal(state().job.takes.length, 0, 'Never replace an active inspection')
  assert.match(await p.innerText('#labNotice'), /Delivery ready/)
  await p.click('#leaveLab')
  await p.waitForSelector('#acceptRig')
  assert.equal(await p.locator('#steps li.done').count(), 5)
  assert.ok(state().elapsed >= 1803000)
  assert.equal(state().job.takes.length, 2)
  assert.ok(!state().job.accepted)
  assert.match(await p.innerText('#briefCheck'), /little nod/)
  assert.match(await p.innerText('#takeCheck'), /test motion.*below the guide/)
  assert.match(await p.innerText('#inventoryInfo'), /1 rig part · 1 control/)
  await p.click('#requestChanges')
  await onScreen(p, '#note')
  await onScreen(p, '#post')
  await p.fill('#note', 'More time on the turn')
  await p.click('#post')
  await p.waitForSelector('#finishActions #brief')
  await p.getByText('Delete', { exact: true }).click()
  await p.click('#pair')
  assert.equal(await p.isVisible('#peerPane'), true)
  await p.click('#acceptRig')
  await p.waitForSelector('#exportProject')
  assert.equal(await p.isVisible('#peerPane'), false)
  assert.equal(await p.isVisible('#inspectRig'), true)
  const accepted = state().job.accepted
  assert.equal(accepted, state().job.takes[1].id)
  await p.click('#another')
  await p.waitForSelector('#pick')
  assert.equal(await p.isVisible('#workbench'), false)
  assert.equal(await p.inputValue('#direction'), '')
  await p.click('#library')
  await p.locator('.character').filter({ hasText: 'Completed' }).first().click()
  await p.waitForSelector('#exportProject')
  assert.equal(await p.locator('.sample').count(), 3)
  assert.ok(await p.isVisible('#clock.over'))
  assert.ok(!await p.isVisible('#overTarget'))
  assert.equal(state().job.accepted, accepted)
  await p.click('#reopenReview')
  await p.waitForSelector('#acceptRig')
  assert.equal(state().job.accepted, null)
  await p.click('#requestChanges')
  await p.fill('#note', 'Let the ears settle.')
  await p.click('#post')
  await p.click('#finishActions #brief')
  await p.waitForSelector('code.workFolder')
  await p.click('#close')
  const repair = read('session.json').ticket
  assert.equal(run(repair, 'begin').status, 0)
  fs.copyFileSync(file('shape.layers.json'), file('repair.layers.json'))
  fs.copyFileSync(file('shape.iki'), file('repair.iki'))
  p.removeAllListeners('dialog')
  const confirmImport = p.waitForEvent('dialog')
  p.once('dialog', d => d.dismiss())
  await p.setInputFiles('#inputProof', file('repair.iki'))
  assert.match((await confirmImport).message(), /withdraw the active request/)
  assert.equal(state().ticket, repair)
  await p.fill('#note', 'Another draft')
  assert.equal(run(repair, 'finish', 'repair.layers.json', 'repair.iki').status, 0)
  await p.waitForFunction(() => document.querySelector('#detail').textContent.includes('Finish your note'))
  assert.equal(await p.evaluate(() => document.activeElement.id), 'note')
  await p.keyboard.type(' in progress')
  await p.keyboard.press('Tab')
  assert.equal(await p.evaluate(() => document.activeElement.id), 'returnPin')
  await p.waitForTimeout(1650)
  assert.equal(await p.evaluate(() => document.activeElement.id), 'returnPin')
  assert.equal(state().job.takes.length, 2)
  await p.keyboard.press('Tab')
  await p.keyboard.press('Tab')
  assert.equal(await p.evaluate(() => document.activeElement.id), 'post')
  const pinned = state().job.pin.asset
  await p.keyboard.press('Enter')
  await p.waitForSelector('#acceptRig')
  assert.equal(state().job.notes[0].asset, pinned)
  assert.equal(state().job.notes[0].text, 'Another draft in progress')
  assert.match(await p.innerText('#notes'), /Earlier note/)
  assert.doesNotMatch(await p.locator('.entry').filter({hasText:'Another draft'}).innerText(), /Earlier note/)
  await p.click('#finishActions #brief')
  await p.waitForSelector('code.workFolder')
  assert.equal(await p.locator('.proofNote').count(), 1)
  assert.match(await p.innerText('.proofNote'), /Another draft in progress/)
  const feedback = JSON.parse(fs.readFileSync(file('brief.txt'), 'utf8').trim().split('\n').at(-1))
  assert.equal(feedback.find(n => n.text === 'Another draft in progress').status, undefined)
  assert.match(feedback.find(n => n.text === 'Let the ears settle.').status, /Earlier context only/)
  await p.click('#close')
  p.on('dialog', d => d.accept())
  await p.click('#cancelRequest')
  await p.waitForSelector('#acceptRig')
  console.log('PASS · cancelled import retains the agent request, delivery waits through Keep note')
  await p.close()
  console.log('PASS · phase reports, pause and overtime, rig inspection, reduced motion, withdrawal, acceptance and library return')
  await checkMotionReview(painting, layers, read('shape.iki'))
}

// Synthetic portable project at step nine. An unclear expression should point
// the client back to the facial artist without forcing a revision.
async function checkMotionReview(painting, layers, model) {
  const tabs = await browser.newContext({ viewport: { width: 1366, height: 810 } })
  const tab = () => open(url('Studio.html'), 1366, 810, tabs, true)
  const p = await open(url('Studio.html'), 1366, 810, tabs)
  const job = initial()
  job.fields.workflow = 'studio'
  job.order = orderFrom(job.fields)
  job.page = 'review'
  job.source = { name: 'Test.png', kind: 'original', data: painting, id: await digest(painting) }
  const hash = await digest(JSON.stringify([painting, layers]))
  const curve = { parameter: 'ParamAngleX', interpolation: 'linear', keys: [[0, 0], [5, 10], [10, 0]] }
  model.parameters.push({ id: 'ParamEyeBallX', name: 'Gaze X', min: -1, max: 1, default: 0 })
  model.motions = { Rehearsal: [{ description: 'Test scene', duration: 10, fadeIn: 0, fadeOut: 0, curves: [curve] }] }
  model.expressions = [{ id: 'Turn', description: 'Test pose', parameters: [{ parameter: 'ParamAngleX', value: 10, blend: 'add' }] }]
  const data = JSON.stringify(model), rig = await digest(data)
  function reply(role, turn, ...evidence) {
    return { role, turn, evidence, job: job.order.job, notes: 'Synthetic fixture', outcome: 'ready' }
  }
  const history = job.order.history
  history.push(reply('director', 1, 'plan.txt'))
  for (const [turn, role] of [[2, 'artist'], [3, 'retoucher']]) {
    const name = role + '.layers.json'
    job.takes.push({ id: role, kind: 'drawing', data: painting, layers, name, turn, hash })
    history.push(reply(role, turn, name))
  }
  history.at(-1).evidence.push('detail/report.json')
  history.at(-1).proof = {
    reference: job.source.id, before: hash, after: hash, registration: [0, 0, 512, 640],
    crops: [{ label: 'Base', box: [0, 0, 128, 128], changed: 0 }],
  }
  history.push({ ...reply('artReview', 4, 'retoucher.layers.json'), outcome: 'approve' })
  job.decision.push({ asset: 'retoucher', hash, turn: 4, reference: job.source.id, outcome: 'approve' })
  for (const role of ['rigger', 'physics', 'animator', 'facial']) {
    const name = role + '.iki', turn = history.length + 1
    job.takes.push({ id: role, kind: 'rig', data, name, turn, hash: rig })
    history.push(reply(role, turn, name))
  }
  history.at(-1).evidence.push('face/report.json', 'face/17-faces.png', 'face/locked-votes.json')
  history.at(-1).proof = { rig, sheet: hash, key: ['Rest', 'Turn'], votes: [
    { reader: 'Fixture', observation: 'Test routing', guesses: ['?', '?'], sheet: hash },
  ] }
  job.view = 'facial'
  for (const art of [false, true]) {
    const r = await open(url('Studio.html'), 1366, 810)
    const exhausted = structuredClone(job)
    const h = exhausted.order.history
    const reviewer = art ? 'artReview' : 'motionReview'
    const role = art ? 'retoucher' : 'facial'
    if (art) {
      h.length = 3
      exhausted.takes.length = 2
      exhausted.decision = []
    }
    const revision = () => ({
      ...reply(reviewer, h.length + 1, exhausted.takes.at(-1).name), outcome: 'revise', returnTo: role,
    })
    function recordReturn() {
      const prev = exhausted.takes.at(-1)
      h.push(revision())
      exhausted.decision.push({ asset: prev.id, hash: prev.hash, turn: h.length, reference: job.source.id, outcome: 'revise' })
    }
    for (const id of ['more1', 'more2']) {
      recordReturn()
      const turn = h.length + 1, name = id + (art ? '.layers.json' : '.iki')
      exhausted.takes.push({ ...exhausted.takes.at(-1), id, name, turn })
      const evidence = [name, id + '/report.json']
      if (!art) evidence.push(id + '/17-faces.png', id + '/locked-votes.json')
      h.push({ ...reply(role, turn, ...evidence), proof: history[art ? 2 : 7].proof })
      exhausted.view = id
    }
    const load = async () => r.setInputFiles('#inputProject', {
      name: 'Review.kanadeus', mimeType: 'application/json', buffer: Buffer.from(await bundle(exhausted)),
    })
    await load()
    await r.waitForSelector('#checkpoint')
    assert.match(await r.innerText('#summary'), /No revisions left/)
    assert.ok(!await r.isVisible('#brief'))
    await r.fill('#note', 'Keep this finding')
    await r.click('#post')
    assert.doesNotMatch(await r.innerText('#checkpoint'), /Return|Request changes/)
    assert.ok(!await r.isVisible('#returnTo'))
    assert.doesNotMatch(await r.innerText('#decision'), /Return to layer artist/)
    await r.setInputFiles('#inputReply', {
      name: 'extra.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(revision())),
    })
    await r.waitForFunction(() => document.querySelector('#toast').textContent.includes('No revisions left'))
    recordReturn()
    await load()
    await r.getByText('Reopen last review', { exact: true }).click()
    await r.getByText(art ? 'Approve drawing' : 'Approve motion', { exact: true }).click()
    await r.waitForFunction(step => document.querySelector('#phaseIndex').textContent === step, art ? 'Step 5 of 10' : 'Step 10 of 10')
    await r.close()
  }
  console.log('PASS · final art and motion approvals, manual reply guard and recovery of older held files')
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.setInputFiles('#inputProject', {
    name: 'Guided.kanadeus', mimeType: 'application/json', buffer: Buffer.from(await bundle(job)),
  })
  await p.waitForSelector('#checkpoint')
  assert.equal(await p.innerText('#phaseIndex'), 'Step 9 of 10')
  // Enter the inspector by keyboard so the pointer stays in the green margin.
  // An idle rig should already be following it before opening the inspector.
  assert.equal(await p.getAttribute('#idle', 'aria-pressed'), 'true')
  assert.equal(await p.getAttribute('#follow', 'aria-pressed'), 'true')
  const stage = await p.locator('#stage').boundingBox()
  const canvas = await p.locator('#live').boundingBox()
  const y = stage.y + stage.height / 2
  assert.ok(stage.x + 12 < canvas.x && stage.x + stage.width - 12 > canvas.x + canvas.width)
  await p.mouse.move(stage.x + 12, y)
  await p.waitForTimeout(650)
  await p.focus('#inspectRig')
  await p.keyboard.press('Enter')
  const gaze = '[data-control="ParamEyeBallX"]'
  await p.locator(gaze).evaluate(el => { el.closest('details').open = true })
  assert.ok(+await p.inputValue(gaze) < -.81, 'Track the left margin on the desk')
  await p.mouse.move(stage.x + stage.width - 12, y)
  await p.waitForFunction(selector => +document.querySelector(selector).value > .81, gaze)
  await p.uncheck('#followGaze')
  await p.click('#leaveLab')
  assert.equal(await p.getAttribute('#follow', 'aria-pressed'), 'false')
  await p.click('#follow')
  // The first drag must hold its place, although it stops the idle motion.
  assert.equal(await p.getAttribute('#idle', 'aria-pressed'), 'true')
  assert.equal(await p.locator('#scrub').evaluate((el) => {
    el.value = 5
    el.dispatchEvent(new Event('input'))
    return el.value
  }), '5', 'The timeline jumped')
  await p.click('#idle')
  // Exercise the user path as well as the synthetic input event.
  const slider = p.locator('#scrub')
  const track = await slider.boundingBox()
  await slider.click({ position: { x: track.width / 2, y: track.height / 2 } })
  const halfway = +await slider.inputValue()
  assert.ok(Math.abs(halfway - 5) < .16, 'The first pointer seek stopped at ' + halfway)
  assert.equal(await p.getAttribute('#idle', 'aria-pressed'), 'false')
  await slider.press('ArrowRight')
  assert.equal(+await slider.inputValue(), +(halfway + .01).toFixed(2))
  assert.equal(await p.innerText('#timer'), '0:' + (halfway + .01).toFixed(2).padStart(5, '0'))
  await p.screenshot({ path: path.join(library, 'scrub.png') })
  console.log('PASS · first idle timeline input, real pointer seek and keyboard step', halfway)
  await p.click('#idle')
  await p.click('#play')
  assert.equal(await p.getAttribute('#idle', 'aria-pressed'), 'false')
  assert.equal(await p.getAttribute('#follow', 'aria-pressed'), 'false')
  assert.ok(await p.isDisabled('#follow'))
  await p.click('#play')
  await p.click('#checkpoint button:has-text("Request changes")')
  assert.equal(await p.evaluate(() => document.activeElement.id), 'note')
  await p.fill('#note', 'Revisit the expression')
  await p.click('#post')
  assert.equal(await p.evaluate(() => document.activeElement.id), 'returnTo')
  assert.equal(await p.inputValue('#returnTo'), 'facial')
  assert.ok(await p.isVisible('#checkpoint button:has-text("Return with notes")'))
  await p.getByText('Delete', { exact: true }).click()
  await p.click('#checkpoint button:has-text("Approve motion")')
  assert.equal(await p.evaluate(() => document.activeElement.id), 'heading')
  assert.equal(await p.innerText('#phaseIndex'), 'Step 10 of 10')
  await p.setInputFiles('#inputReply', {
    name: 'delivery.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(reply('delivery', 10, 'facial.iki'))),
  })
  await p.waitForSelector('#acceptRig')
  await p.waitForFunction(() => document.querySelector('#saveState').textContent === 'Draft saved locally')
  const pending = await tab()
  await p.click('#acceptRig')
  await p.waitForSelector('#exportProject')
  await pending.click('#acceptRig')
  await pending.waitForSelector('#modal[open]')
  assert.equal(await pending.innerText('#modalTitle'), 'Another tab has a newer copy')
  assert.ok(await warnsOnExit(pending), 'A rejected acceptance leaves the old draft in this tab')
  assert.ok(await pending.isVisible('#acceptRig'), 'A rejected save must not mark a rig as accepted')
  const accepted = await tab()
  await p.click('#reopenReview')
  await p.waitForSelector('#acceptRig')
  await accepted.click('#reopenReview')
  await accepted.waitForSelector('#modal[open]')
  assert.equal(await accepted.innerText('#modalTitle'), 'Another tab has a newer copy')
  assert.ok(await warnsOnExit(accepted), 'A rejected reopen leaves the accepted version in this tab')
  assert.ok(await accepted.isVisible('#exportProject'), 'A rejected save must not reopen an accepted rig')
  await tabs.close()
  console.log('PASS · stale tabs cannot silently finish or reopen a rig')
  console.log('PASS · guided motion review, specialist routing, approval and final delivery')
}
