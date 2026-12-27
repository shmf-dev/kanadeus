// Runs inside the jail. See desktop/test.nix.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const [electronPath, appPath, playwright, base, home] = process.argv.slice(2)
const { _electron } = createRequire(import.meta.url)(playwright)
const { KANADEUS_HOME: library, KANADEUS_FILES: files } = process.env

// 1. The limits hold for any process in the jail, before trusting the app.
const denied = (label, action) => assert.throws(action, (e) => /ENOENT|EROFS|EACCES|EPERM/.test(e.code), label)
denied('private file', () => fs.readFileSync(path.join(base, 'private.txt')))
denied('link out of the exchange folder', () => fs.readFileSync(path.join(files, 'link.txt')))
denied('write to the store', () => fs.writeFileSync('/nix/store/kanadeus-test', ''))
denied('write to the app', () => fs.writeFileSync(path.join(appPath, 'main.js'), ''))
for (const file of ['/etc/passwd', '/etc/shadow', '/run/user', '/run/dbus', '/nix/var', '/root', home + '/.ssh', home + '/.config'])
  assert.ok(!fs.existsSync(file), file + ' should not exist')
const status = fs.readFileSync('/proc/self/status', 'utf8')
assert.match(status, /CapEff:\s+0+\n/)
assert.match(status, /CapBnd:\s+0+\n/)
assert.match(status, /NoNewPrivs:\s+1/)
assert.ok(fs.readdirSync('/proc').filter((s) => /^\d+$/.test(s)).length < 10, 'Other processes are visible')
assert.deepEqual(Object.keys(os.networkInterfaces()).filter((n) => n !== 'lo'), [])
await assert.rejects(new Promise((resolve, reject) =>
  net.connect({ host: '1.1.1.1', port: 443, timeout: 3000 }, resolve).on('error', reject)))
assert.equal(fs.statSync(library).mode & 0o777, 0o700)
console.log('PASS · the jail hides home, other processes and the network, with no privileges to gain')

// 2. The real app works within those limits.
const app = await _electron.launch({ executablePath: electronPath, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', appPath], env: { ...process.env }, chromiumSandbox: true, timeout: 40000 })
let output = ''
app.process().stdout.on('data', (d) => (output += d))
app.process().stderr.on('data', (d) => (output += d))
try {
  const page = await app.firstWindow()
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.waitForSelector('body[data-ready]')
  assert.equal(page.url().split('#')[0], 'kanadeus://studio/')
  assert.deepEqual(await page.evaluate(() => [typeof require, typeof process, typeof module]), ['undefined', 'undefined', 'undefined'])
  assert.ok(!app.process().spawnargs.some((a) => a.includes('no-sandbox')), 'Chromium must keep its own sandbox')

  // The page process has its own sandbox inside the jail.
  const pid = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getOSProcessId())
  const renderer = fs.readFileSync('/proc/' + pid + '/status', 'utf8')
  assert.match(renderer, /Seccomp:\s+2/)
  assert.ok(renderer.match(/NSpid:(.*)/)[1].trim().split(/\s+/).length > 1, 'The page shares the app’s process namespace')
  console.log('PASS · the page runs in Chromium’s own sandbox and has no Node access')

  assert.equal(await page.evaluate(() => fetch('https://example.com').then(() => 'reached', () => 'blocked')), 'blocked')
  assert.equal(await page.evaluate(() => fetch('/api/list', { method: 'POST', body: '{}' }).then((r) => r.status)), 403)
  assert.equal(await page.evaluate(() => fetch('/../main.js').then((r) => r.status)), 404)
  assert.equal(await page.evaluate(() => window.open('https://example.com')), null)

  // WebGL drives every rig. This run uses software rendering, so check a real GPU by hand.
  const gl = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'))
  assert.ok(gl, 'WebGL2 is unavailable')

  // Save through the interface and read it back from the library on disk.
  if (await page.locator('#modal[open]').count()) await page.click('#close')
  const png = Buffer.from(await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 512
    c.height = 640
    const g = c.getContext('2d')
    g.fillStyle = '#b86745'
    g.fillRect(90, 100, 332, 450)
    return c.toDataURL().split(',')[1]
  }), 'base64')
  await page.setInputFiles('#inputArt', { name: 'Test shape.png', mimeType: 'image/png', buffer: png })
  await page.waitForFunction(() => /Saved in library/.test(document.querySelector('#saveState').textContent))
  await page.click('#prepare')
  await page.getByText('Copy request', { exact: true }).waitFor()
  const work = await page.textContent('#content code.workFolder')
  assert.ok(work.startsWith(library + '/'))
  assert.ok(fs.readFileSync(path.join(work, 'reference.png')).equals(png))
  const { ticket } = JSON.parse(fs.readFileSync(path.join(work, 'session.json'), 'utf8'))
  const begin = spawnSync(process.execPath, ['studio.mjs', 'begin', ticket], { cwd: work, encoding: 'utf8' })
  assert.equal(begin.status, 0, begin.stderr)
  await page.waitForFunction(() => /Reading the brief/.test(document.querySelector('#detail').textContent))
  console.log('PASS · a commission reaches the library and the agent’s progress comes back without a server')

  // Electron has no prompt(), so renaming must not depend on one.
  if (await page.locator('#modal[open]').count()) await page.click('#close')
  await page.click('#library')
  await page.getByText('Rename', { exact: true }).click()
  await page.getByLabel('Character name').fill('Not this')
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('.shelfRow').getByText('Not this').count(), 0)
  await page.getByText('Rename', { exact: true }).click()
  await page.getByLabel('Character name').fill('Mina')
  await page.keyboard.press('Enter')
  await page.locator('.shelfRow strong', { hasText: 'Mina' }).waitFor()
  await page.click('#close')
  console.log('PASS · a character can be renamed')

  // Downloads stay in the exchange folder and never replace a file.
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 0 }) })
  fs.writeFileSync(path.join(files, 'proof.txt'), 'keep me')
  await page.evaluate(() => {
    for (const name of ['proof.txt', '../../escape.txt']) {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob(['new']))
      a.download = name
      a.click()
    }
  })
  const saved = () => fs.readdirSync(files).filter((f) => f.endsWith('.txt') && f !== 'link.txt')
  // Chromium writes beside the final name and then renames, so wait for the names to settle.
  const expected = ['_.._escape.txt', 'proof (2).txt', 'proof.txt'].join()
  for (let i = 0; saved().sort().join() !== expected && i < 50; i++) await new Promise((r) => setTimeout(r, 100))
  assert.equal(saved().sort().join(), expected)
  assert.equal(fs.readFileSync(path.join(files, 'proof.txt'), 'utf8'), 'keep me')
  assert.deepEqual(errors, [])
  assert.deepEqual(fs.readdirSync(base).sort(), ['files', 'library'], 'Nothing may appear beside the two folders')
  console.log('PASS · downloads stay in the exchange folder and existing files survive')

  // A moving square, exported from the review desk and decoded again by the page.
  const shape = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 256
    c.height = 320
    const g = c.getContext('2d')
    g.fillStyle = '#e02020'
    g.fillRect(78, 100, 100, 120)
    return c.toDataURL()
  })
  const rig = {
    version: 1, name: 'Square', canvas: { width: 256, height: 320 },
    parameters: [{ id: 'ParamAngleX', name: 'Turn', min: -30, max: 30, default: 0 }],
    textures: [{ source: shape }],
    parts: [{ id: 'z_back', width: 256, height: 320, order: 0, color: [1, 1, 1, 1], transform: { x: 0, y: 0 },
      texture: { index: 0, uv: { x: 0, y: 0, width: 1, height: 1 } },
      bindings: [{ parameter: 'ParamAngleX', channel: 'translateX', from: -60, to: 60 }] },
      { id: 'a_front', width: 20, height: 20, order: 1, color: [0, 0, 1, 1], transform: { x: 0, y: -120, opacity: 0.5 } }],
    motions: { Rehearsal: [{ description: 'Test', duration: 10, fadeIn: 0, fadeOut: 0,
      curves: [{ parameter: 'ParamAngleX', interpolation: 'linear', keys: [[0, -30], [5, 30], [10, -30]] }] }] },
  }
  if (await page.locator('#modal[open]').count()) await page.click('#close')
  // Importing by hand asks before it withdraws the agent's request.
  await page.evaluate(() => { window.confirm = () => true })
  const layer = (name) => ({ name, x: 0, y: 0, w: 256, h: 320, png: shape })
  const stack = { format: 'kanadeus-layers-1', painting: shape, layers: [layer('a_front.png'), layer('z_back.png')] }
  await page.setInputFiles('#inputProof', { name: 'square.layers.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(stack)) })
  await page.waitForFunction(() => document.querySelector('#inventoryInfo').textContent.includes('2 painted layers'))
  await page.setInputFiles('#inputProof', { name: 'square.iki', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(rig)) })
  await page.waitForSelector('#play')
  // Moving the timeline must work at once, while the idle motion still runs.
  if (await page.getAttribute('#idle', 'aria-pressed') !== 'true') await page.click('#idle')
  assert.equal(await page.getAttribute('#idle', 'aria-pressed'), 'true')
  assert.equal(await page.locator('#scrub').evaluate((el) => {
    el.value = 5
    el.dispatchEvent(new Event('input'))
    return el.value
  }), '5', 'The timeline jumped')
  await page.click('#download')
  await page.getByText('Save layered PSD', { exact: true }).click()
  const psd = await onDisk('square.psd')
  assert.equal(psd.toString('latin1', 0, 4), '8BPS')
  assert.deepEqual([psd.readUInt32BE(14), psd.readUInt32BE(18), psd.readInt16BE(42)], [320, 256, -2])
  // The painting lists its layers by name. The file must follow the rig, back to front.
  const spots = ['z_back', 'a_front'].map((name) => psd.indexOf(Buffer.from('8BIMnorm', 'latin1'), psd.indexOf(name) - 80))
  assert.ok(spots[0] > 0 && spots[0] < spots[1], 'Layers are out of order')
  assert.deepEqual(spots.map((i) => psd[i + 8]), [255, 128])
  // The puppet must hold the same square, moved by the same parameter.
  await page.getByText('Save Inochi2D puppet (experimental)', { exact: true }).click()
  const inp = await onDisk('square.inp')
  const end = 12 + inp.readUInt32BE(8)
  assert.equal(inp.toString('latin1', 0, 8), 'TRNSRTS\0')
  assert.equal(inp.toString('latin1', end, end + 8), 'TEX_SECT')
  assert.equal(inp.readUInt32BE(end + 8), 2)
  const puppet = JSON.parse(inp.toString('utf8', 12, end))
  const [back, front] = puppet.nodes.children
  assert.deepEqual([back.name, front.name, front.opacity], ['z_back', 'a_front', 0.5])
  assert.ok(front.zsort < back.zsort, 'The front part must have the lower depth')
  assert.deepEqual(front.transform.trans, [0, 120, 0])
  const [turn] = puppet.param
  assert.deepEqual([turn.name, turn.min[0], turn.max[0], turn.axis_points], ['ParamAngleX', -30, 30, [[0, 0.5, 1], [0]]])
  assert.deepEqual(turn.bindings.map((b) => [b.node, b.param_name, b.values]), [[back.uuid, 'transform.t.x', [[-60], [0], [60]]]])
  await page.getByText('Save image or video', { exact: true }).click()
  await page.locator('.export select').last().selectOption('30')
  async function exported(label, name, type) {
    await page.getByText(label, { exact: true }).click()
    await page.waitForFunction((n) => document.querySelector('.export ~ p').textContent.startsWith('Saved ' + n), name, { timeout: 60000 })
    return 'data:' + type + ';base64,' + (await onDisk(name)).toString('base64')
  }
  async function onDisk(name) {
    const file = path.join(files, name)
    // The page finishes before the download reaches the disk.
    const size = () => (fs.existsSync(file) ? fs.statSync(file).size : 0)
    for (let last = -1, i = 0; i < 50 && (!size() || size() !== last); i++) {
      last = size()
      await new Promise((r) => setTimeout(r, 100))
    }
    return fs.readFileSync(file)
  }
  const probe = (data, times) => page.evaluate(async ([data, times]) => {
    const video = times.length > 0
    const el = document.createElement(video ? 'video' : 'img')
    el.muted = true
    el.src = data
    if (video)
      await new Promise((resolve, reject) => {
        el.oncanplaythrough = resolve
        el.onerror = () => reject(Error(el.error.message))
      })
    else await el.decode()
    const c = document.createElement('canvas')
    c.width = el.videoWidth || el.naturalWidth
    c.height = el.videoHeight || el.naturalHeight
    const g = c.getContext('2d', { willReadFrequently: true })
    const frames = []
    for (const t of video ? times : [0]) {
      if (video)
        await new Promise((resolve) => {
          el.onseeked = resolve
          el.currentTime = t + 0.001
        })
      g.clearRect(0, 0, c.width, c.height)
      g.drawImage(el, 0, 0)
      const row = g.getImageData(0, 160, c.width, 1).data
      const red = [...Array(c.width).keys()].filter((x) => row[x * 4] > 150 && row[x * 4 + 1] < 100 && row[x * 4 + 3] > 128)
      frames.push({ left: red[0], right: red.at(-1), corner: [...g.getImageData(1, 1, 1, 1).data] })
    }
    return { width: c.width, height: c.height, duration: el.duration, frames }
  }, [data, times])
  const near = (frame, left) => {
    assert.ok(Math.abs(frame.left - left) <= 1 && Math.abs(frame.right - left - 99) <= 1, JSON.stringify([frame, left]))
  }
  const still = await probe(await exported('Save this pose as transparent PNG', 'square.png', 'image/png'), [])
  assert.deepEqual([still.width, still.height], [256, 320])
  near(still.frames[0], 138)
  assert.equal(still.frames[0].corner[3], 0)
  for (const [label, name, type, alpha] of [
    ['Save scene as MP4', 'square.mp4', 'video/mp4', 255],
    ['Save transparent scene as WebM', 'square.webm', 'video/webm', 0],
  ]) {
    const clip = await probe(await exported(label, name, type), [0, 2.5, 5, 7.5])
    assert.deepEqual([clip.width, clip.height], [256, 320])
    assert.ok(Math.abs(clip.duration - 10) < 0.05, name + ' lasts ' + clip.duration)
    clip.frames.forEach((frame, i) => {
      near(frame, [18, 78, 138, 78][i])
      assert.equal(frame.corner[3], alpha, name)
    })
  }
  const loop = await page.evaluate(async (data) => {
    const decoder = new ImageDecoder({ data: await (await fetch(data)).arrayBuffer(), type: 'image/gif' })
    await decoder.tracks.ready
    const { frameCount, repetitionCount } = decoder.tracks.selectedTrack
    const { image } = await decoder.decode({ frameIndex: 100 })
    const c = new OffscreenCanvas(image.displayWidth, image.displayHeight)
    const g = c.getContext('2d')
    g.drawImage(image, 0, 0)
    const row = g.getImageData(0, 160, c.width, 1).data
    const red = [...Array(c.width).keys()].filter((x) => row[x * 4] > 150 && row[x * 4 + 1] < 100)
    return { frameCount, forever: repetitionCount === Infinity, time: image.timestamp, left: red[0], right: red.at(-1), corner: [...g.getImageData(1, 1, 1, 1).data] }
  }, await exported('Save scene as GIF', 'square.gif', 'image/gif'))
  near(loop, 138)
  assert.deepEqual([loop.frameCount, loop.forever, loop.time, loop.corner], [200, true, 5e6, [255, 255, 255, 255]])
  // Closing the panel stops the work and leaves no file.
  await page.getByText('Save scene as MP4', { exact: true }).click()
  await page.click('#close')
  await page.waitForFunction(() => /Stopped/.test(document.querySelector('.export ~ p').textContent))
  assert.equal(fs.readdirSync(files).filter((f) => f.endsWith('.mp4')).length, 1)
  assert.deepEqual(errors, [])
  console.log('PASS · a pose and its scene export as PNG, MP4, GIF and transparent WebM with exact timing, the painting as a layered PSD and the rig as an Inochi2D puppet')

  // The lesson exercises video decoding and the animation loop.
  const film = await page.evaluate(() => new Promise((resolve) => {
    const video = document.createElement('video')
    video.muted = true
    video.oncanplay = () => resolve('ready')
    video.onerror = () => resolve('error ' + video.error?.message)
    setTimeout(() => resolve('timeout'), 8000)
    video.src = JSON.parse(document.getElementById('resources').textContent).lesson.film
  }))
  assert.equal(film, 'ready')
  console.log('PASS · WebGL2 and the lesson film play')
  console.log('Left in the exchange folder: ' + fs.readdirSync(files).join(', '))
} catch (e) {
  console.error(output)
  throw e
} finally {
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
}
