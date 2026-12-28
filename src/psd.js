// Layered PSD from a painting returned by the kit. The painting file lists its
// layers by name only. The rig built from it knows the drawing order, resting
// opacity, alternate drawings and masks.
import { ROLE_TABLE, partIdsOfRole } from '@ikijs/editor'

const utf16 = (s) => [...s].flatMap((c) => [c.charCodeAt(0) >> 8, c.charCodeAt(0) & 255])
const u16 = (v) => [(v >> 8) & 255, v & 255]
const u32 = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]
const ascii = (s) => [...s].map((c) => c.charCodeAt(0))

// One channel of straight RGBA pixels, compressed by row.
export function packChannel(px, width, height, channel) {
  const counts = new Uint8Array(height * 2)
  // PackBits adds at most one byte for every 128.
  const out = new Uint8Array(height * (width + Math.ceil(width / 128)))
  const row = new Uint8Array(width)
  let o = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0, p = y * width * 4 + channel; x < width; x++, p += 4) row[x] = px[p]
    const start = o
    let x = 0
    while (x < width) {
      let run = 1
      while (run < 128 && x + run < width && row[x + run] === row[x]) run++
      if (run > 2) {
        out[o++] = 257 - run
        out[o++] = row[x]
        x += run
        continue
      }
      const from = x
      x += run
      while (x < width && x - from < 128 && !(x + 2 < width && row[x] === row[x + 1] && row[x] === row[x + 2])) x++
      if (x - from > 128) x = from + 128
      out[o++] = x - from - 1
      for (let i = from; i < x; i++) out[o++] = row[i]
    }
    counts.set(u16(o - start), y * 2)
  }
  return { counts, data: out.slice(0, o) }
}

// Layers run from back to front. Each is { name, x, y, w, h, pixels, opacity, hidden, mask? }.
export function psdLayer({ name, x, y, w, h, pixels, opacity = 1, hidden, mask }) {
  const channels = [[-1, pixels, 3], [0, pixels, 0], [1, pixels, 1], [2, pixels, 2], ...(mask ? [[-2, mask, 3]] : [])]
  const packed = channels.map(([id, px, k]) => ({ id, ...packChannel(px, w, h, k) }))
  const box = [...u32(y), ...u32(x), ...u32(y + h), ...u32(x + w)]
  const short = ascii(name.slice(0, 255))
  const title = [short.length, ...short]
  while (title.length % 4) title.push(0)
  const wide = [...u32(name.length), ...utf16(name)]
  while (wide.length % 4) wide.push(0)
  const extra = [
    ...(mask ? [...u32(20), ...box, 0, 0, 0, 0] : u32(0)),
    ...u32(0),
    ...title,
    ...ascii('8BIMluni'), ...u32(wide.length), ...wide,
  ]
  return {
    record: new Uint8Array([
      ...box, ...u16(channels.length),
      ...packed.flatMap((c) => [...u16(c.id), ...u32(2 + c.counts.length + c.data.length)]),
      ...ascii('8BIMnorm'), Math.round(opacity * 255), 0, hidden ? 10 : 8, 0,
      ...u32(extra.length), ...extra,
    ]),
    body: packed.flatMap((c) => [new Uint8Array([0, 1]), c.counts, c.data]),
  }
}

export function psdFile(width, height, layers, pixels) {
  // Readers expect the flat copy over white, with its transparency beside it.
  const flat = new Uint8ClampedArray(pixels)
  for (let p = 0; p < flat.length; p += 4)
    for (let k = 0; k < 3; k++) flat[p + k] = 255 + ((flat[p + k] - 255) * flat[p + 3]) / 255
  const merged = [0, 1, 2, 3].map((k) => packChannel(flat, width, height, k))
  const size = (list) => list.reduce((n, b) => n + b.length, 0)
  const parts = [...layers.map((l) => l.record), ...layers.flatMap((l) => l.body)]
  const length = 2 + size(parts)
  const pad = length % 2
  return new Blob([
    new Uint8Array([
      ...ascii('8BPS'), ...u16(1), 0, 0, 0, 0, 0, 0, ...u16(4), ...u32(height), ...u32(width), ...u16(8), ...u16(3),
      ...u32(0), ...u32(0),
      ...u32(length + pad + 8), ...u32(length + pad),
      // A negative count marks the fourth flat channel as transparency.
      ...u16(-layers.length),
    ]),
    ...parts,
    new Uint8Array(pad + 4),
    new Uint8Array([0, 1]),
    ...merged.map((c) => c.counts),
    ...merged.map((c) => c.data),
  ], { type: 'image/vnd.adobe.photoshop' })
}

const aliases = { eyebrow_L: 'brow_L', eyebrow_R: 'brow_R', eye_white_L: 'eye_L', eye_white_R: 'eye_R' }
const roleOf = (file) => {
  const role = file.replace(/\.png$/i, '')
  return aliases[role] ?? role
}
const table = new Map(ROLE_TABLE.map((r, i) => [r.role, i]))

// The kit's own naming rules, for a painting that has no rig yet.
function standard(role) {
  const detail = /^(detail|swing|piece|under)_(face|body|hair_front|hair_back|hair_side_[LR])__/.exec(role)
  const lower = /^(leg|shoe)_[LR]$/.exec(role)
  const lash = /^lash_(?:closed|smile)_([LR])$/.exec(role)
  const place = detail
    ? table.get(detail[2]) + (detail[1] === 'under' ? -0.1 : 0.1)
    : lower
      ? table.get('body') - (lower[1] === 'leg' ? 0.4 : 0.3)
      : table.get(lash ? 'lash_' + lash[1] : role)
  const gaze = /^(?:iris|pupil|highlight)_([LR])$/.exec(role)
  return {
    place,
    opacity: 1,
    hidden: !!lash || role === 'mouth_open' || role.startsWith('forearm_pose_'),
    masks: gaze ? ['eye_' + gaze[1]] : /^mouth_(teeth|tongue)$/.test(role) ? ['mouth_inner'] : [],
  }
}

function fromRig(model, role) {
  const ids = table.has(role) ? partIdsOfRole(role) : [role]
  const part = model.parts.find((p) => p.id === role) ?? model.parts.find((p) => ids.includes(p.id))
  if (!part) return null
  let opacity = part.transform.opacity ?? 1
  for (const b of part.bindings ?? []) {
    const p = b.channel === 'opacity' && model.parameters.find((q) => q.id === b.parameter)
    if (p) opacity *= b.from + ((b.to - b.from) * (p.default - p.min)) / (p.max - p.min)
  }
  opacity = Math.max(0, Math.min(1, opacity))
  const hidden = opacity < 0.002
  return { place: part.order, opacity: hidden ? 1 : opacity, hidden, masks: part.clip?.masks ?? [] }
}

export function arrange(layers, model) {
  const roles = layers.map((l) => roleOf(l.name))
  // Use one source of order for the whole stack, never a mixture.
  let plans = model && roles.map((r) => fromRig(model, r))
  const rigged = plans?.every(Boolean)
  if (!rigged) plans = roles.map(standard)
  const known = plans.every((p) => p.place != null)
  const rows = layers.map((layer, i) => ({ layer, role: roles[i], ...plans[i], i }))
  // Without a complete order, keep the file's own.
  if (known) rows.sort((a, b) => a.place - b.place || a.i - b.i)
  return { rows, order: rigged ? 'rig' : known ? 'names' : 'file' }
}

async function open(data) {
  const image = new Image()
  image.src = data
  await image.decode()
  return image
}

export async function savePsd(painting, model) {
  const { width, height } = painting
  const { rows, order } = arrange(painting.layers, model)
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const read = async (w, h, draws) => {
    canvas.width = w
    canvas.height = h
    for (const { png, x, y } of draws) ctx.drawImage(await open(png), x, y)
    return ctx.getImageData(0, 0, w, h).data
  }
  const byRole = new Map(rows.map((r) => [r.role, r.layer]))
  const layers = []
  for (const { layer, role, opacity, hidden, masks } of rows) {
    const { x, y, w, h, png } = layer
    const over = masks.map((id) => byRole.get(id)).filter(Boolean)
    layers.push(
      psdLayer({
        name: role, x, y, w, h, opacity, hidden,
        pixels: await read(w, h, [{ png, x: 0, y: 0 }]),
        mask: over.length && (await read(w, h, over.map((m) => ({ png: m.png, x: m.x - x, y: m.y - y })))),
      })
    )
  }
  const flat = await read(width, height, [{ png: painting.data, x: 0, y: 0 }])
  return { blob: psdFile(width, height, layers, flat), order }
}
