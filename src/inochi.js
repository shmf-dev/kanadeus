// Experimental: a finished rig as an Inochi2D puppet (.inp).
//
// Matrix deformers become nodes at their pivots. Inochi2D has no warp grids,
// so what a grid does to a part is baked into that part's own mesh, one
// parameter at a time. The engine does the baking, so the shapes are its own.
import { landParts, ParameterStore } from '@ikijs/engine'
import { physicsInputs } from '@ikijs/format'

const none = 0xffffffff
const near = 1e-6
// Pendulum size in pixels. The swing stays small, where it moves like a spring.
const pendulum = { length: 200, throw: 10 }
const spring = 9.8 * 1000

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const tidy = (v) => +v.toFixed(5) || 0
const signed = (v, p) => clamp((v - p.default) / (Math.max(p.max - p.default, p.default - p.min) || 1), -1, 1)

// Inochi2D parameters hold one or two axes. Two that share a grid become one.
function axes(model) {
  const known = new Map(model.parameters.map((p) => [p.id, p]))
  const pairs = new Map()
  const lost = new Set()
  for (const { warp2d } of [...model.parts, ...(model.deformers ?? [])]) {
    if (!warp2d) continue
    const { parameter: x, parameterY: y } = warp2d
    if (pairs.get(x)?.[1] === y && pairs.get(x)[0] === x) continue
    if (pairs.has(x) || pairs.has(y)) lost.add(x + ' and ' + y)
    else for (const id of [x, y]) pairs.set(id, [x, y])
  }
  const seen = new Set()
  const list = []
  for (const { id } of model.parameters) {
    if (seen.has(id)) continue
    const ids = pairs.get(id) ?? [id]
    ids.forEach((i) => seen.add(i))
    list.push(ids.map((i) => known.get(i)))
  }
  return { list, lost }
}

// Everything that depends on a parameter, as { parameter, values }.
function uses(item) {
  return [
    ...(item.warps ?? []).map((w) => [w.parameter, w.keyforms.map((k) => k.value)]),
    ...(item.warp2d ? [[item.warp2d.parameter, item.warp2d.valuesX], [item.warp2d.parameterY, item.warp2d.valuesY]] : []),
    ...(item.bindings ?? []).map((b) => [b.parameter, []]),
    ...(item.occlusion ? [[item.occlusion.parameter, item.occlusion.stops.map((s) => s.value)]] : []),
  ]
}

const opacities = (part) => (part.bindings ?? []).filter((b) => b.channel === 'opacity')
const product = (list, read) => list.reduce((v, b) => v * read(b), 1)

// Add points until straight lines follow the curve.
function follow(points, curve) {
  const out = [points[0]]
  const split = (a, b, depth) => {
    const off = [0.25, 0.5, 0.75].some((t) =>
      Math.abs(curve(a + (b - a) * t) - (curve(a) + (curve(b) - curve(a)) * t)) > 0.01)
    if (off && depth < 5) {
      split(a, (a + b) / 2, depth + 1)
      split((a + b) / 2, b, depth + 1)
    } else out.push(b)
  }
  for (let i = 1; i < points.length; i++) split(points[i - 1], points[i], 0)
  return out
}

export function puppet(model) {
  const notes = []
  const params = new Map(model.parameters.map((p) => [p.id, p]))
  const deformers = new Map((model.deformers ?? []).map((d) => [d.id, d]))
  const parts = [...model.parts].map((p, i) => ({ p, i })).sort((a, b) => (a.p.order ?? 0) - (b.p.order ?? 0) || a.i - b.i).map(({ p }) => p)
  const { list, lost } = axes(model)
  if (lost.size) notes.push('These share a parameter with another pair, so their corners are approximate: ' + [...lost].join('; ') + '.')
  if (model.physicsChains?.length) notes.push('Hair chains are not included.')
  if (model.motions || model.loops || model.expressions) notes.push('Motions and expressions are not included.')

  // A spring that also carries its input directly has no equal in Inochi2D.
  // That share is moved to the input itself: spring = swing + input.
  const rigs = (model.physics ?? []).map((rig) => ({ ...rig, from: physicsInputs(rig) }))
  const direct = (rig) => rig.from.filter((i) => i.mode !== 'lag' && params.has(i.parameter))
  const driven = new Map(rigs.map((r) => [r.output.parameter, r]))

  // Where each axis needs a key.
  const keys = new Map(model.parameters.map((p) => [p.id, new Set([p.min, p.default, p.max])]))
  for (const item of [...model.parts, ...deformers.values()])
    for (const [id, values] of uses(item))
      for (const v of values) if (v > params.get(id).min && v < params.get(id).max) keys.get(id).add(v)
  for (const rig of rigs) {
    const out = params.get(rig.output.parameter)
    for (const { parameter, weight } of direct(rig)) {
      const p = params.get(parameter)
      const reach = Math.max(p.max - p.default, p.default - p.min)
      for (const v of keys.get(out.id)) {
        const at = p.default + ((v - out.default) / (rig.output.scale * weight)) * reach
        if (at > p.min && at < p.max) keys.get(parameter).add(at)
      }
    }
  }
  const grids = new Map(
    [...keys].map(([id, set]) => {
      const p = params.get(id)
      let points = [...set].sort((a, b) => a - b).filter((v, i, all) => !i || v - all[i - 1] > near)
      const place = new ParameterStore([p])
      for (const part of model.parts) {
        const mine = opacities(part).filter((b) => b.parameter === id)
        if (mine.length > 1)
          points = follow(points, (v) => {
            place.set(id, v)
            return product(mine, (b) => b.from + (b.to - b.from) * place.normalized(id))
          })
      }
      return [id, points]
    })
  )

  let uuid = 0
  const node = (type, name, children = []) => ({
    uuid: ++uuid, name, type, enabled: true, zsort: 0,
    transform: { trans: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1] }, lockToRoot: false, children,
  })
  const inputs = list.map((axis) => {
    const [x, y] = axis
    // Physics replaces a value, so what it drives must rest at zero.
    const shift = axis.map((p) => (driven.has(p.id) ? p.default : 0))
    const span = (p, i, key) => (p ? tidy(p[key] - shift[i]) : key === 'max' ? 1 : 0)
    return {
      axis,
      points: [grids.get(x.id), y ? grids.get(y.id) : [0]],
      // Everything this parameter reaches, directly or through a spring.
      reach: new Set([...axis.map((p) => p.id), ...rigs.filter((r) => direct(r).some((i) => axis.some((p) => p.id === i.parameter))).map((r) => r.output.parameter)]),
      param: {
        uuid: ++uuid,
        name: axis.map((p) => p.id).join(' + '),
        is_vec2: !!y,
        min: [span(x, 0, 'min'), span(y, 1, 'min')],
        max: [span(x, 0, 'max'), span(y, 1, 'max')],
        defaults: [span(x, 0, 'default'), y ? span(y, 1, 'default') : 0],
        axis_points: axis.map((p) => grids.get(p.id).map((v) => (v - p.min) / (p.max - p.min || 1))).concat(y ? [] : [[0]]),
        merge_mode: 'Additive',
        bindings: [],
      },
    }
  })

  // The pose at one key, with the rest of the character at rest.
  const pose = ({ axis }, at) => {
    const values = Object.fromEntries(axis.map((p, i) => [p.id, at[i]]))
    for (const rig of rigs) {
      const share = direct(rig).reduce((sum, i) =>
        i.parameter in values ? sum + i.weight * signed(values[i.parameter], params.get(i.parameter)) : sum, 0)
      const out = params.get(rig.output.parameter)
      if (share && !(out.id in values)) values[out.id] = out.default + share * rig.output.scale
    }
    return values
  }
  const bind = (input, target, name, value, rest) => {
    const values = input.points[0].map((x) => input.points[1].map((y) => value(pose(input, [x, y]), [x, y])))
    const still = (v) => (Array.isArray(v) ? v.every((p) => Math.abs(p[0]) < 1e-3 && Math.abs(p[1]) < 1e-3) : Math.abs(v - rest) < near)
    if (values.every((column) => column.every(still))) return
    input.param.bindings.push({
      node: target.uuid, param_name: name, values,
      isSet: values.map((column) => column.map(() => true)),
      interpolate_mode: 'Linear',
    })
  }
  const affecting = (...items) => {
    const ids = new Set(items.flatMap((item) => uses(item).map(([id]) => id)))
    return inputs.filter((input) => [...input.reach].some((id) => ids.has(id)))
  }
  const evaluate = (values) => {
    const store = new ParameterStore(model.parameters)
    for (const [id, v] of Object.entries(values)) store.set(id, v)
    return store
  }

  // Move, turn and scale a node as an Iki transform does. Inochi2D's y goes down.
  const channels = [
    ['translateX', 'x', 0, 'transform.t.x', 1],
    ['translateY', 'y', 0, 'transform.t.y', -1],
    ['rotate', 'rotation', 0, 'transform.r.z', -Math.PI / 180],
    ['scaleX', 'scaleX', 1, 'transform.s.x'],
    ['scaleY', 'scaleY', 1, 'transform.s.y'],
  ]
  function transform(target, item, offset) {
    const rest = evaluate({})
    const sum = (channel, store) =>
      (item.bindings ?? []).reduce((v, b) => (b.channel === channel ? v + b.from + (b.to - b.from) * store.normalized(b.parameter) : v), 0)
    const at = {}
    for (const [channel, key, base, name, unit] of channels) {
      const start = (item.transform?.[key] ?? base) + sum(channel, rest)
      at[key] = start
      if (!(item.bindings ?? []).some((b) => b.channel === channel)) continue
      for (const input of affecting({ bindings: item.bindings.filter((b) => b.channel === channel) }))
        bind(input, target, name, (values) => {
          const change = sum(channel, evaluate(values)) - sum(channel, rest)
          return unit ? tidy(change * unit) : tidy((start + change) / (start || 1))
        }, unit ? 0 : 1)
    }
    target.transform = {
      trans: [tidy(at.x + offset.x), tidy(-(at.y + offset.y)), 0],
      rot: [0, 0, tidy(-at.rotation * (Math.PI / 180))],
      scale: [tidy(at.scaleX) || 1, tidy(at.scaleY) || 1],
    }
  }

  const root = node('Node', 'Root')
  const homes = new Map()
  // The node a deformer became, and where its origin is in the engine's space.
  function home(id) {
    if (id === undefined) return { node: root, origin: { x: 0, y: 0 } }
    if (homes.has(id)) return homes.get(id)
    const d = deformers.get(id)
    const above = deformers.get(d.parent)
    const own = node('Node', d.id)
    let result
    if (d.kind === 'warp') result = home(d.parent)
    else if (above?.kind === 'warp') {
      // Riding a grid moves and turns the pivot. That needs a node of its own.
      const { node: parent, origin } = home(above.id)
      const ride = node('Node', d.id + ' ride', [own])
      const probe = {
        id: 'probe', color: [1, 1, 1, 1], width: 1, height: 1, order: 0, deformer: 'seat',
        transform: { x: d.pivot.x, y: d.pivot.y }, mesh: { vertices: [0, 0, 1, 0], uvs: [0, 0, 0, 0], indices: [] },
      }
      const small = {
        parameters: model.parameters, parts: [probe],
        deformers: [{ ...above, parent: undefined }, { id: 'seat', pivot: d.pivot, parent: above.id }],
      }
      const seat = (values) => {
        const [x, y, x2, y2] = landParts(small, values, ['probe']).get('probe')
        return { x, y, turn: Math.atan2(y2 - y, x2 - x) }
      }
      const rest = seat({})
      ride.transform.trans = [tidy(rest.x - origin.x), tidy(origin.y - rest.y), 0]
      ride.transform.rot[2] = tidy(-rest.turn)
      for (const input of affecting(above)) {
        bind(input, ride, 'transform.t.x', (v) => tidy(seat(v).x - rest.x), 0)
        bind(input, ride, 'transform.t.y', (v) => tidy(rest.y - seat(v).y), 0)
        bind(input, ride, 'transform.r.z', (v) => tidy(rest.turn - seat(v).turn), 0)
      }
      transform(own, d, { x: 0, y: 0 })
      parent.children.push(ride)
      result = { node: own, origin: d.pivot }
    } else {
      const { node: parent, origin } = home(d.parent)
      transform(own, d, { x: d.pivot.x - origin.x, y: d.pivot.y - origin.y })
      parent.children.push(own)
      result = { node: own, origin: d.pivot }
    }
    homes.set(id, result)
    return result
  }

  const quad = (uv) => ({
    vertices: [-0.5, 0.5, 0.5, 0.5, -0.5, -0.5, 0.5, -0.5],
    uvs: [uv.x, uv.y, uv.x + uv.width, uv.y, uv.x, uv.y + uv.height, uv.x + uv.width, uv.y + uv.height],
    indices: [0, 1, 2, 2, 1, 3],
  })
  const textures = (model.textures ?? []).map((t) => t.source)
  const blank = textures.length
  const pairs = (points, rest) => {
    const out = []
    for (let i = 0; i < points.length; i += 2) out.push([tidy(points[i] - rest[i]), tidy(rest[i + 1] - points[i + 1])])
    return out
  }
  const made = new Map()
  const build = (part, depth, name = part.id) => {
    const { node: parent, origin } = home(part.deformer)
    const mesh = part.mesh ?? quad(part.texture?.uv ?? { x: 0, y: 0, width: 1, height: 1 })
    const shape = { ...part, mesh, bindings: part.bindings?.filter((b) => b.channel !== 'opacity') }
    const out = node('Part', name)
    const warp = deformers.get(part.deformer)
    // On a grid, everything that moves the part is baked together. Off a grid
    // only its own keyforms are, and the node carries the rest.
    const grid = warp?.kind === 'warp'
    const small = {
      parameters: model.parameters,
      parts: [grid ? shape : { ...shape, deformer: undefined, transform: undefined, bindings: undefined }],
      deformers: grid ? [{ ...warp, parent: undefined }] : [],
    }
    const land = (values) => landParts(small, values, [part.id]).get(part.id)
    const rest = land({})
    let middle = { x: 0, y: 0 }
    if (grid) {
      const [xs, ys] = [0, 1].map((k) => rest.filter((_, i) => i % 2 === k))
      middle = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 }
      out.transform.trans = [tidy(middle.x - origin.x), tidy(origin.y - middle.y), 0]
    } else transform(out, shape, { x: -origin.x, y: -origin.y })
    for (const input of affecting(...(grid ? [shape, warp] : [{ warps: part.warps, warp2d: part.warp2d }])))
      bind(input, out, 'deform', (values) => pairs(land(values), rest))
    const faded = opacities(part)
    for (const input of inputs) {
      const mine = faded.filter((b) => input.axis.some((p) => p.id === b.parameter))
      if (mine.length)
        bind(input, out, 'opacity', (values) => {
          const store = evaluate(values)
          return tidy(product(mine, (b) => b.from + (b.to - b.from) * store.normalized(b.parameter)))
        }, 1)
    }
    const [r, g, b, a] = part.color
    if (!part.texture) textures[blank] = null
    Object.assign(out, {
      zsort: -depth,
      mesh: {
        verts: [...rest].map((v, i) => tidy(i % 2 ? middle.y - v : v - middle.x)),
        // Inochi2D textures fade out at their border, so stay at the center of the blank one.
        uvs: part.texture ? [...mesh.uvs] : [...mesh.uvs].fill(0.5), indices: [...mesh.indices], origin: [0, 0],
      },
      textures: [part.texture ? part.texture.index : blank, none, none],
      blend_mode: 'Normal', tint: [r, g, b], screenTint: [0, 0, 0],
      mask_threshold: 0.5, opacity: tidy(a * (part.transform?.opacity ?? 1)),
    })
    parent.children.push(out)
    return out
  }
  const covers = []
  parts.forEach((part, depth) => {
    const out = build(part, depth)
    made.set(part.id, out)
    if (part.clip?.masks?.length) covers.push([out, part.clip.masks, 'Mask'])
    else if (part.occlusion) {
      // Outside what covers it a part is drawn once. Inside, a copy fades.
      const copy = build(part, depth, part.id + ' covered')
      const { parameter, stops, by } = part.occlusion
      covers.push([out, by, 'DodgeMask'], [copy, by, 'Mask'])
      const input = inputs.find((i) => i.axis.some((p) => p.id === parameter))
      const amount = (v) => {
        const next = stops.findIndex((s) => v <= s.value)
        if (next < 1) return (next ? stops.at(-1) : stops[0]).amount
        const [lo, hi] = [stops[next - 1], stops[next]]
        return lo.amount + ((hi.amount - lo.amount) * (v - lo.value)) / (hi.value - lo.value)
      }
      bind(input, copy, 'opacity', (values) => tidy(1 - amount(values[parameter])), 1)
    }
  })
  for (const [out, sources, mode] of covers)
    out.masks = sources.filter((id) => made.has(id)).map((id) => ({ source: made.get(id).uuid, mode }))

  // Each spring becomes a pendulum. Its inputs push the point it hangs from.
  for (const rig of rigs) {
    const input = inputs.find((i) => i.axis[0].id === rig.output.parameter)
    if (!input || input.axis.length > 1) {
      notes.push('The physics called ' + rig.id + ' is not included.')
      continue
    }
    const rate = Math.sqrt(rig.stiffness / rig.mass)
    const swing = Object.assign(node('SimplePhysics', rig.id), {
      param: input.param.uuid, model_type: 'Pendulum', map_mode: 'XY',
      gravity: (rate * rate * pendulum.length) / spring, length: pendulum.length, frequency: 1,
      angle_damping: rig.damping / (2 * Math.sqrt(rig.stiffness * rig.mass)), length_damping: 0.5,
      output_scale: [(rig.output.scale * pendulum.length) / pendulum.throw, 0], local_only: false,
    })
    for (const pushed of inputs) {
      const mine = rig.from.filter((i) => pushed.axis.some((p) => p.id === i.parameter))
      if (mine.length)
        bind(pushed, swing, 'transform.t.x', (values) =>
          tidy(mine.reduce((sum, i) => sum + i.weight * signed(values[i.parameter], params.get(i.parameter)), 0) * pendulum.throw), 0)
    }
    root.children.push(swing)
  }

  const json = {
    meta: { name: model.name ?? 'Character', version: '1.0-alpha' },
    physics: { pixelsPerMeter: 1000, gravity: 9.8 },
    nodes: root,
    param: inputs.map((i) => i.param),
    automation: [],
    animations: {},
  }
  return { json, textures, notes }
}

const text = new TextEncoder()
const table = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n
})
const word = (v) => new Uint8Array([v >>> 24, v >>> 16, v >>> 8, v])
function chunk(type, data) {
  const body = new Uint8Array(4 + data.length)
  body.set(text.encode(type))
  body.set(data, 4)
  let crc = -1
  for (const b of body) crc = table[(crc ^ b) & 255] ^ (crc >>> 8)
  return [word(data.length), body, word(~crc)]
}
// Inochi2D stores colors already multiplied by alpha. A canvas would divide
// them again and lose the edges, so write the PNG here.
export async function multipliedPng({ width, height, data }) {
  const line = width * 4
  const rows = new Uint8Array((line + 1) * height)
  let above = new Uint8Array(line)
  for (let y = 0; y < height; y++) {
    const row = new Uint8Array(line)
    for (let x = 0; x < line; x += 4) {
      const p = y * line + x
      const a = data[p + 3]
      for (let k = 0; k < 3; k++) row[x + k] = Math.round((data[p + k] * a) / 255)
      row[x + 3] = a
    }
    const o = y * (line + 1)
    rows[o] = 2
    for (let x = 0; x < line; x++) rows[o + 1 + x] = row[x] - above[x]
    above = row
  }
  const packed = await new Response(new Blob([rows]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer()
  return new Blob([
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    ...chunk('IHDR', new Uint8Array([...word(width), ...word(height), 8, 6, 0, 0, 0])),
    ...chunk('IDAT', new Uint8Array(packed)),
    ...chunk('IEND', new Uint8Array()),
  ])
}

async function pixels(source) {
  if (!source) return { width: 1, height: 1, data: new Uint8Array([255, 255, 255, 255]) }
  const blob = await (await fetch(source)).blob()
  const image = await createImageBitmap(blob, { premultiplyAlpha: 'none' })
  const canvas = document.createElement('canvas')
  canvas.width = image.width
  canvas.height = image.height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(image, 0, 0)
  image.close()
  return ctx.getImageData(0, 0, canvas.width, canvas.height)
}

export async function saveInochi(model) {
  const { json, textures, notes } = puppet(model)
  const body = text.encode(JSON.stringify(json))
  const pieces = ['TRNSRTS\0', word(body.length), body, 'TEX_SECT', word(textures.length)]
  for (const source of textures) {
    const png = await multipliedPng(await pixels(source))
    pieces.push(word(png.size), new Uint8Array([0]), png)
  }
  return { blob: new Blob(pieces, { type: 'application/octet-stream' }), notes }
}
