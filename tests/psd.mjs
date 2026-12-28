// The PSD has to hold the painting's own pixels, stacked and masked like its rig.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createCanvas, loadImage } from '@napi-rs/canvas'

function unpack(data, at, counts, width) {
  const out = []
  for (const count of counts) {
    const end = at + count, row = out.length
    while (at < end) {
      const n = data.readInt8(at++)
      if (n < 0) {
        for (let i = 0; i < 1 - n; i++) out.push(data[at])
        at++
      } else {
        out.push(...data.subarray(at, at + n + 1))
        at += n + 1
      }
    }
    assert.equal(at, end)
    assert.equal(out.length - row, width, 'A row has the wrong length')
  }
  return out
}
const rowCounts = (data, at, n) => Array.from({ length: n }, (_, i) => data.readUInt16BE(at + i * 2))
function readPsd(data) {
  assert.equal(data.toString('latin1', 0, 4), '8BPS')
  const height = data.readUInt32BE(14), width = data.readUInt32BE(18)
  assert.deepEqual([data.readUInt32BE(26), data.readUInt32BE(30)], [0, 0])
  const end = 42 + data.readUInt32BE(38)
  let at = 44
  const layers = Array.from({ length: -data.readInt16BE(42) }, () => {
    const [y, x, bottom, right] = [0, 4, 8, 12].map((i) => data.readInt32BE(at + i))
    const channels = Array.from({ length: data.readUInt16BE(at + 16) }, (_, i) =>
      ({ id: data.readInt16BE(at + 18 + i * 6), size: data.readUInt32BE(at + 20 + i * 6) }))
    at += 18 + channels.length * 6
    assert.equal(data.toString('latin1', at, at + 8), '8BIMnorm')
    const opacity = data[at + 8], hidden = !!(data[at + 10] & 2)
    const extra = at + 16
    at = extra + data.readUInt32BE(at + 12)
    const name = data.subarray(extra, at).toString('latin1').match(/8BIMluni.{8}([^]*)/s)[1].replaceAll('\0', '')
    return { name, x, y, w: right - x, h: bottom - y, opacity, hidden, channels }
  })
  for (const layer of layers)
    for (const c of layer.channels) {
      assert.equal(data.readUInt16BE(at), 1)
      c.data = unpack(data, at + 2 + layer.h * 2, rowCounts(data, at + 2, layer.h), layer.w)
      at += c.size
    }
  assert.ok(end - at < 2, 'The layer section has the wrong length')
  at = end + 4
  assert.equal(data.readUInt16BE(at), 1)
  const flat = unpack(data, at + 2 + height * 8, rowCounts(data, at + 2, height * 4), width)
  return { width, height, layers, flat }
}
const channel = (rgba, k) => Array.from({ length: rgba.length / 4 }, (_, i) => rgba[i * 4 + k])
const source = (canvas) => 'data:image/png;base64,' + canvas.toBuffer('image/png').toString('base64')
const pixels = async (png) => {
  const image = await loadImage(Buffer.from(png.split(',')[1], 'base64'))
  const g = createCanvas(image.width, image.height).getContext('2d')
  g.drawImage(image, 0, 0)
  return g.getImageData(0, 0, image.width, image.height).data
}

export async function checkPsd(p, png) {
  // Soft edges and gradients exercise both kinds of compressed row.
  const paint = (name, x, y, w, h, color) => {
    const canvas = createCanvas(w, h), g = canvas.getContext('2d')
    const fade = g.createLinearGradient(0, 0, w, h)
    fade.addColorStop(0, color)
    fade.addColorStop(1, '#203040')
    g.fillStyle = fade
    g.beginPath()
    g.ellipse(w / 2, h / 2, w / 2 - 3, h / 2 - 3, 0, 0, Math.PI * 2)
    g.fill()
    return { name: name + '.png', x, y, w, h, png: source(canvas), canvas }
  }
  // Out of order on purpose. Only the rig knows how they stack.
  const layers = [
    paint('lash_closed_L', 200, 210, 81, 20, '#301010'),
    paint('iris_L', 215, 190, 50, 61, '#30a060'),
    paint('eye_L', 200, 200, 80, 40, '#ffffff'),
    paint('face', 100, 90, 300, 401, '#f0d0c0'),
  ]
  const whole = createCanvas(512, 640)
  for (const i of [3, 2, 1]) whole.getContext('2d').drawImage(layers[i].canvas, layers[i].x, layers[i].y)
  const painting = source(whole)
  const part = (id, order, opacity, rest) => ({
    id, order, width: 100, height: 100, color: [1, 1, 1, 1], transform: { x: 256, y: 320, opacity },
    texture: { index: 0, uv: { x: 0, y: 0, width: 1, height: 1 } },
    mesh: { vertices: [-0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5], uvs: [0, 1, 1, 1, 1, 0, 0, 0], indices: [0, 1, 2, 0, 2, 3] }, ...rest,
  })
  const rig = {
    version: 1, name: 'Shape', canvas: { width: 512, height: 640 },
    parameters: [{ id: 'ParamEyeLOpen', name: 'Eye', min: 0, max: 1, default: 1 }],
    textures: [{ source: painting }],
    parts: [
      part('face', 0, 0.5), part('eye_L', 1, 1), part('iris_L', 2, 1, { clip: { masks: ['eye_L'] } }),
      part('lash_closed_L', 3, 1, { bindings: [{ parameter: 'ParamEyeLOpen', channel: 'opacity', from: 1, to: 0 }] }),
    ],
  }
  const add = async (name, body) => {
    await p.setInputFiles('#inputProof', { name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(body)) })
    await p.waitForFunction((name) => document.querySelector('#sceneTitle').textContent === name, name)
  }
  const save = async () => {
    await p.click('#download')
    const [file] = await Promise.all([
      p.waitForEvent('download'), p.getByText('Save layered PSD', { exact: true }).click(),
    ])
    assert.equal(file.suggestedFilename(), 'shape.psd')
    await p.click('#close')
    return readPsd(fs.readFileSync(await file.path()))
  }
  await p.setInputFiles('#inputArt', { name: 'Test shape.png', mimeType: 'image/png', buffer: png })
  await p.waitForSelector('#loaded')
  await p.click('#prepare')
  await p.waitForSelector('#modal[open]')
  await p.keyboard.press('Escape')
  await add('shape.layers.json', { format: 'kanadeus-layers-1', painting, layers: layers.map(({ canvas, ...l }) => l) })

  // Before there is a rig, the kit's layer names give the order.
  const named = await save()
  assert.deepEqual(named.layers.map((l) => l.name), ['face', 'eye_L', 'iris_L', 'lash_closed_L'])
  assert.deepEqual(named.layers.map((l) => l.opacity), [255, 255, 255, 255])

  await add('shape.iki', rig)
  const psd = await save()
  assert.deepEqual([psd.width, psd.height], [512, 640])
  assert.deepEqual(psd.layers.map((l) => [l.name, l.opacity, l.hidden]), [
    ['face', 128, false], ['eye_L', 255, false], ['iris_L', 255, false], ['lash_closed_L', 255, true],
  ])
  for (const layer of psd.layers) {
    const from = layers.find((l) => l.name === layer.name + '.png')
    assert.deepEqual([layer.x, layer.y, layer.w, layer.h], [from.x, from.y, from.w, from.h])
    const rgba = await pixels(from.png)
    const get = (id) => layer.channels.find((c) => c.id === id)?.data
    assert.deepEqual(get(-1), channel(rgba, 3), layer.name + ' transparency')
    // Color under a fully transparent pixel is never seen. Half steps may round either way.
    for (const k of [0, 1, 2]) {
      const want = channel(rgba, k), got = get(k)
      assert.ok(want.every((v, i) => rgba[i * 4 + 3] < 255 || v === got[i]), layer.name + ' color')
    }
    assert.equal(!!get(-2), layer.name === 'iris_L', 'Only the iris is masked')
  }
  // The iris is cut by the eye below it, which starts 10 px lower.
  const iris = psd.layers[2], mask = iris.channels.find((c) => c.id === -2).data
  assert.equal(mask[5 * iris.w + 25], 0)
  assert.equal(mask[30 * iris.w + 25], 255)
  const flat = channel(await pixels(painting), 3)
  assert.deepEqual(psd.flat.slice(-flat.length), flat)
  assert.equal(psd.flat[0], 255, 'The flat copy sits over white')
  await p.close()
  console.log('PASS · a painting saves as a layered PSD with its own pixels, stacked and masked like the rig')
}
