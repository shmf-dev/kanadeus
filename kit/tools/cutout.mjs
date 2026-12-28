import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { checkBudget, checkSize } from '../src/rig.js'
import { decode, encode } from './pixels.mjs'
import { started } from './entry.mjs'

const digest = (data) => createHash('sha256').update(data).digest('hex')
const validName = (id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id)
function local(root, name, limit = 90000000) {
  if (typeof name !== 'string' || !/^[a-zA-Z0-9_/-]+\.(png|json)$/.test(name))
    throw Error('Use a relative PNG path inside the cutout folder.')
  let file = root
  for (const item of name.split('/')) {
    if (!item) throw Error('Invalid path in cutout manifest.')
    file = path.join(file, item)
    if (fs.lstatSync(file).isSymbolicLink()) throw Error('Cutout inputs must be ordinary files.')
  }
  const stat = fs.statSync(file)
  if (!stat.isFile() || stat.size > limit) throw Error('Invalid cutout input ' + name)
  return fs.readFileSync(file)
}
// Manifest order is back to front. An exposed fill must fail even if it has
// exactly the same color as the reference or another layer underneath.
export function cutout(root, reference = 'reference.png') {
  const { width: w, height: h, layers, background } = JSON.parse(local(root, 'manifest.json', 524288))
  if (!Array.isArray(layers) || layers.length < 2)
    throw Error('Supply separate character layers in manifest.json.')
  checkBudget(layers.length, 'cutout layers')
  checkSize(w, h, layers.length)
  const n = w * h,
    ref = decode(local('.', reference), w, h)
  const load = (name) => decode(local(root, name), w, h)
  const paper = background ? load(background) : new Uint32Array(n)
  const surface = new Uint32Array(n),
    filled = new Uint8Array(n)
  const ids = new Set(),
    roles = new Set(),
    images = new Map(),
    counts = []
  let original = 0,
    extra = 0,
    back = 0,
    alternates = 0
  const fail = (msg, i, part) => {
    throw Error(msg + ' at ' + (i % w) + ',' + Math.floor(i / w) + (part ? ' in ' + part : ''))
  }
  for (const entry of layers) {
    const { id, role = id, visible, mask, hidden, file, alternate } = entry
    if (!validName(id) || !validName(role) || ids.has(id) || roles.has(role.toLowerCase()))
      throw Error('Expected a unique layer id and rig role for ' + id)
    ids.add(id)
    roles.add(role.toLowerCase())
    // Expression surfaces appear via rig controls, never in the stacked neutral.
    if (alternate) {
      if (
        visible ||
        mask ||
        hidden ||
        file ||
        !/^(mouth_(inner|teeth|tongue)|lip_lower|blush_[LR])$/.test(role)
      )
        throw Error('Use alternate only for a separate mouth or blush surface.')
      const raw = local(root, alternate),
        pixels = decode(raw, w, h)
      let count = 0
      for (const sample of pixels) if (sample >>> 24) count++
      if (!count) throw Error('Empty expression surface ' + id)
      counts.push({ id, role, original: 0, added: 0, alternate: count })
      alternates++
      images.set(role + '.png', raw)
      continue
    }
    if (visible && mask) throw Error('Use visible or mask, never both for ' + id)
    const v = visible ? load(visible) : mask ? load(mask) : null,
      b = hidden ? load(hidden) : null
    if (mask)
      for (let i = 0; i < n; i++) {
        const alpha = v[i] >>> 24
        if (alpha && alpha !== 255) fail('Mask alpha must be 0 or 255', i, id)
        v[i] = alpha ? ref[i] : 0
      }
    if (!v && !b) throw Error('Missing visible or hidden paint for ' + id)
    const raw = file ? local(root, file) : null,
      whole = raw && decode(raw, w, h)
    const layer = new Uint32Array(n)
    let kept = 0,
      painted = 0
    for (let i = 0; i < n; i++) {
      const src = v?.[i] || 0,
        fill = b?.[i] || 0
      if (src >>> 24) {
        if (surface[i]) fail('Two owners', i, id)
        if (src !== ref[i]) fail('Original sample changed', i, id)
        if (fill >>> 24 || (filled[i] && src >>> 24 < 255)) fail('Fill reaches the surface', i, id)
        surface[i] = layer[i] = src
        kept++
      } else if (fill >>> 24) {
        if (surface[i]) fail('Fill covers an original pixel', i, id)
        filled[i] = 1
        layer[i] = fill
        painted++
      }
      if (whole && (whole[i] >>> 24 || layer[i]) && whole[i] !== layer[i])
        fail('Combined layer differs from split', i, id)
    }
    if (!kept && !painted) throw Error('Empty layer ' + id)
    original += kept
    extra += painted
    counts.push({ id, role, original: kept, added: painted })
    images.set(role + '.png', raw || encode(w, h, layer))
  }
  const flat = surface.slice()
  for (let i = 0; i < n; i++) {
    if (surface[i]) {
      if (paper[i] >>> 24 && surface[i] >>> 24 < 255) fail('Paper under translucent character', i)
    } else {
      if (filled[i]) fail('Uncovered hidden paint', i)
      if (paper[i] >>> 24) {
        flat[i] = paper[i]
        back++
      }
    }
    if (flat[i] !== ref[i] && (flat[i] >>> 24 || ref[i] >>> 24))
      fail('Missing or changed source pixel', i)
    if (!(ref[i] >>> 24)) ref[i] = flat[i] = 0
  }
  if (!original) throw Error('No original character pixels assigned.')
  const report = {
    width: w,
    height: h,
    original,
    added: extra,
    alternates,
    background: back,
    sourceHash: digest(ref),
    rebuiltHash: digest(flat),
    layers: counts,
  }
  return { report, images, painting: encode(w, h, surface), flattened: encode(w, h, flat) }
}
export function saveProof(dir, result) {
  fs.writeFileSync(path.join(dir, 'cutout.json'), JSON.stringify(result.report, null, 2))
  fs.writeFileSync(path.join(dir, 'painting.png'), result.painting)
  fs.writeFileSync(path.join(dir, 'flattened.png'), result.flattened)
}
if (started(import.meta.url)) {
  const [root, out] = process.argv.slice(2)
  if (!root || !out) throw Error('Use npm run cutout -- parts-01 proof-01')
  const result = cutout(root)
  fs.mkdirSync(out)
  saveProof(out, result)
  const { original, added, layers } = result.report
  console.log(
    layers.length,
    'layers,',
    original,
    'original character pixels,',
    added,
    'hidden samples. Exact visible RGBA match.'
  )
}
