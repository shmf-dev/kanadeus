// Animated GIF. One palette for the whole scene keeps flat colors from
// flickering, and each frame stores only what changed since the last one.
const cell = (r, g, b) => ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)

export function census() {
  const count = new Float64Array(32768),
    sums = new Float64Array(32768 * 3)
  return {
    add(px) {
      for (let i = 0; i < px.length; i += 4) {
        const c = cell(px[i], px[i + 1], px[i + 2])
        count[c]++
        sums[c * 3] += px[i]
        sums[c * 3 + 1] += px[i + 1]
        sums[c * 3 + 2] += px[i + 2]
      }
    },
    // Median cut. The background keeps its exact color.
    palette(size, exact) {
      const colors = []
      for (let c = 0; c < 32768; c++)
        if (count[c])
          // Small areas such as eyes matter more than their pixel count.
          colors.push({ rgb: [0, 1, 2].map((k) => sums[c * 3 + k] / count[c]), weight: Math.sqrt(count[c]) })
      const boxOf = (items) => {
        let total = 0
        const mean = [0, 0, 0]
        for (const { rgb, weight } of items) {
          total += weight
          for (let k = 0; k < 3; k++) mean[k] += rgb[k] * weight
        }
        for (let k = 0; k < 3; k++) mean[k] /= total
        const spread = [0, 0, 0]
        for (const { rgb, weight } of items)
          for (let k = 0; k < 3; k++) spread[k] += weight * (rgb[k] - mean[k]) ** 2
        const error = Math.max(...spread)
        return { items, mean, error, axis: spread.indexOf(error) }
      }
      const boxes = [boxOf(colors)]
      while (boxes.length < size - 1) {
        const i = boxes.reduce((best, b, j) => (b.error > boxes[best].error ? j : best), 0)
        const { items, mean, axis, error } = boxes[i]
        if (error < 1e-6) break
        const low = items.filter((c) => c.rgb[axis] <= mean[axis])
        const high = items.filter((c) => c.rgb[axis] > mean[axis])
        if (!low.length || !high.length) break
        boxes.splice(i, 1, boxOf(low), boxOf(high))
      }
      return [exact, ...boxes.map((b) => b.mean.map(Math.round))]
    },
  }
}

// Map to the palette with a slight fixed pattern, which stays still in motion.
const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v - 7.5) * 0.7)
export function mapper(palette) {
  const known = new Int16Array(1 << 18).fill(-1)
  const nearest = (r, g, b) => {
    let best = 0,
      distance = Infinity
    for (let i = 0; i < palette.length; i++) {
      const [x, y, z] = palette[i]
      const d = 3 * (r - x) ** 2 + 5 * (g - y) ** 2 + 2 * (b - z) ** 2
      if (d < distance) {
        distance = d
        best = i
      }
    }
    return best
  }
  const [R, G, B] = palette[0]
  const limit = (v) => (v < 0 ? 0 : v > 255 ? 255 : v)
  return (px, width) => {
    const out = new Uint8Array(px.length / 4)
    for (let i = 0, p = 0; i < out.length; i++, p += 4) {
      if (px[p] === R && px[p + 1] === G && px[p + 2] === B) continue
      const shift = bayer[((Math.floor(i / width) & 3) << 2) | (i % width & 3)]
      const r = limit(px[p] + shift),
        g = limit(px[p + 1] + shift),
        b = limit(px[p + 2] + shift)
      const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2)
      if (known[key] < 0) known[key] = nearest((r & 252) + 2, (g & 252) + 2, (b & 252) + 2)
      out[i] = known[key]
    }
    return out
  }
}

function lzw(data) {
  const out = [8]
  const clear = 256
  // The generation in each entry empties the table without rewriting it.
  const table = new Int32Array(4096 * 256)
  let generation = 0,
    next, bits, held = 0, count = 0, block = []
  const put = (code) => {
    held |= code << count
    count += bits
    while (count >= 8) {
      block.push(held & 255)
      held >>>= 8
      count -= 8
      if (block.length === 255) flush()
    }
  }
  const flush = () => {
    if (block.length) out.push(block.length, ...block)
    block = []
  }
  const reset = () => {
    generation++
    next = 258
    bits = 9
  }
  reset()
  put(clear)
  let prefix = data[0]
  for (let i = 1; i < data.length; i++) {
    const at = (prefix << 8) | data[i]
    if (table[at] >>> 12 === generation) {
      prefix = table[at] & 4095
      continue
    }
    put(prefix)
    if (next === 4096) {
      put(clear)
      reset()
    } else {
      table[at] = (generation << 12) | next
      if (next === 1 << bits) bits++
      next++
    }
    prefix = data[i]
  }
  put(prefix)
  // The reader has added one more entry by now and may have widened its codes.
  if (next === 1 << bits && bits < 12) bits++
  put(257)
  if (count) block.push(held & 255)
  flush()
  out.push(0)
  return new Uint8Array(out)
}

const u16 = (v) => [v & 255, v >> 8]
export function writer(width, height, palette, delay) {
  const unchanged = palette.length
  if (unchanged > 255) throw Error('Leave one palette entry for unchanged pixels.')
  const table = new Uint8Array(768)
  palette.forEach((rgb, i) => table.set(rgb, i * 3))
  const parts = [
    Uint8Array.from('GIF89a', (c) => c.charCodeAt(0)),
    new Uint8Array([...u16(width), ...u16(height), 0xf7, 0, 0]),
    table,
    // Repeat forever.
    new Uint8Array([0x21, 0xff, 11, ...[...'NETSCAPE2.0'].map((c) => c.charCodeAt(0)), 3, 1, 0, 0, 0]),
  ]
  let last
  return {
    add(frame) {
      let left = 0, top = 0, right = width - 1, bottom = height - 1
      if (last) {
        left = width
        top = height
        right = bottom = -1
        for (let y = 0, i = 0; y < height; y++)
          for (let x = 0; x < width; x++, i++)
            if (frame[i] !== last[i]) {
              if (x < left) left = x
              if (x > right) right = x
              if (y < top) top = y
              bottom = y
            }
        // A still frame needs one pixel to hold its time.
        if (right < 0) left = top = right = bottom = 0
      }
      const w = right - left + 1,
        h = bottom - top + 1
      const data = new Uint8Array(w * h)
      for (let y = 0, o = 0; y < h; y++)
        for (let x = 0, i = (top + y) * width + left; x < w; x++, i++, o++)
          data[o] = last && frame[i] === last[i] ? unchanged : frame[i]
      parts.push(
        new Uint8Array([0x21, 0xf9, 4, last ? 5 : 4, ...u16(delay), unchanged, 0]),
        new Uint8Array([0x2c, ...u16(left), ...u16(top), ...u16(w), ...u16(h), 0]),
        lzw(data)
      )
      last = frame
    },
    finish: () => new Blob([...parts, new Uint8Array([0x3b])], { type: 'image/gif' }),
  }
}
