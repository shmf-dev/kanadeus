// Small video containers for frames encoded by the browser. One video track,
// no sound. A chunk is { data, alpha?, time, key } with time in microseconds.
const ascii = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0))
function join(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
const u16 = (v) => [(v >>> 8) & 255, v & 255]
const u32 = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]
const bytes = (...parts) =>
  join(parts.map((p) => (typeof p === 'string' ? ascii(p) : typeof p === 'number' ? [p] : p)))

// ISO codes shared by both containers. Browsers report names.
const codes = {
  primaries: { bt709: 1, bt470bg: 5, smpte170m: 6, bt2020: 9 },
  transfer: { bt709: 1, smpte170m: 6, linear: 8, 'iec61966-2-1': 13 },
  matrix: { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6, 'bt2020-ncl': 9 },
}
const colorOf = (space) => ({
  primaries: codes.primaries[space?.primaries] ?? 2,
  transfer: codes.transfer[space?.transfer] ?? 2,
  matrix: codes.matrix[space?.matrix] ?? 2,
  full: !!space?.fullRange,
})

// MP4 for H.264, with the index first so that players and sites can stream it.
export function mp4({ width, height, fps, chunks, description, colorSpace }) {
  const box = (type, ...body) => {
    const data = bytes(...body)
    return bytes(u32(data.length + 8), type, data)
  }
  const full = (type, flags, ...body) => box(type, u32(flags), ...body)
  const zeros = (n) => new Uint8Array(n)
  // One tick is a hundredth of a frame.
  const scale = fps * 100
  const length = chunks.length * 100
  const matrix = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].flatMap(u32)
  const color = colorOf(colorSpace)
  const entry = box(
    'avc1',
    zeros(6), u16(1), zeros(16), u16(width), u16(height), u32(0x480000), u32(0x480000), zeros(4), u16(1),
    zeros(32), u16(24), u16(0xffff),
    box('avcC', description),
    box('colr', 'nclx', u16(color.primaries), u16(color.transfer), u16(color.matrix), color.full ? 128 : 0)
  )
  // Some encoders reorder frames. Record how far each one moved.
  const shifts = chunks.map((c, i) => Math.round((c.time * scale) / 1e6) - i * 100)
  const keys = chunks.flatMap((c, i) => (c.key ? [i + 1] : []))
  const samples = (offset) =>
    box(
      'stbl',
      full('stsd', 0, u32(1), entry),
      full('stts', 0, u32(1), u32(chunks.length), u32(100)),
      ...(shifts.some(Boolean)
        ? [full('ctts', 0x1000000, u32(shifts.length), shifts.flatMap((s) => [...u32(1), ...u32(s)]))]
        : []),
      full('stss', 0, u32(keys.length), keys.flatMap(u32)),
      full('stsc', 0, u32(1), u32(1), u32(chunks.length), u32(1)),
      full('stsz', 0, u32(0), u32(chunks.length), chunks.flatMap((c) => u32(c.data.length))),
      full('stco', 0, u32(1), u32(offset))
    )
  const index = (offset) =>
    box(
      'moov',
      full('mvhd', 0, zeros(8), u32(scale), u32(length), u32(0x10000), u16(0x100), zeros(10), matrix, zeros(24), u32(2)),
      box(
        'trak',
        full('tkhd', 3, zeros(8), u32(1), zeros(4), u32(length), zeros(16), matrix, u32(width * 65536), u32(height * 65536)),
        box(
          'mdia',
          full('mdhd', 0, zeros(8), u32(scale), u32(length), u16(0x55c4), zeros(2)),
          full('hdlr', 0, zeros(4), 'vide', zeros(12), 'Video\0'),
          box(
            'minf',
            full('vmhd', 1, zeros(8)),
            box('dinf', full('dref', 0, u32(1), full('url ', 1))),
            samples(offset)
          )
        )
      )
    )
  const type = box('ftyp', 'isom', u32(512), 'isomiso2avc1mp41')
  const offset = type.length + index(0).length + 8
  const size = chunks.reduce((n, c) => n + c.data.length, 0)
  return new Blob([type, index(offset), bytes(u32(size + 8), 'mdat'), ...chunks.map((c) => c.data)], { type: 'video/mp4' })
}

// WebM for VP9. The optional second picture in each block carries transparency.
export function webm({ width, height, fps, chunks, colorSpace }) {
  const vint = (n) => {
    // Eight bytes hold any file size this studio can produce.
    const out = [1, 0, 0, 0, 0, 0, 0, 0]
    for (let i = 7; i > 0; i--, n = Math.floor(n / 256)) out[i] = n % 256
    return out
  }
  const uint = (n) => {
    const out = []
    do out.unshift(n % 256)
    while ((n = Math.floor(n / 256)))
    return out
  }
  const el = (id, ...body) => {
    const data = bytes(...body)
    return bytes(uint(id), vint(data.length), data)
  }
  const num = (id, n) => el(id, uint(n))
  const alpha = chunks.some((c) => c.alpha)
  const color = colorOf(colorSpace)
  const ms = (c) => Math.round(c.time / 1000)
  const duration = new DataView(new ArrayBuffer(8))
  duration.setFloat64(0, (chunks.length * 1000) / fps)
  const header = el(
    0x1a45dfa3,
    num(0x4286, 1), num(0x42f7, 1), num(0x42f2, 4), num(0x42f3, 8), el(0x4282, 'webm'), num(0x4287, 4), num(0x4285, 2)
  )
  const info = el(
    0x1549a966,
    num(0x2ad7b1, 1e6), el(0x4489, new Uint8Array(duration.buffer)), el(0x4d80, 'Kanadeus'), el(0x5741, 'Kanadeus')
  )
  const tracks = el(
    0x1654ae6b,
    el(
      0xae,
      num(0xd7, 1), num(0x73c5, 1), num(0x83, 1), num(0x9c, 0), num(0x23e383, Math.round(1e9 / fps)), el(0x86, 'V_VP9'),
      ...(alpha ? [num(0x55ee, 1)] : []),
      el(
        0xe0,
        num(0xb0, width), num(0xba, height),
        ...(alpha ? [num(0x53c0, 1)] : []),
        el(0x55b0, num(0x55b1, color.matrix), num(0x55b9, color.full ? 2 : 1), num(0x55ba, color.transfer), num(0x55bb, color.primaries))
      )
    )
  )
  const clusters = [],
    cues = []
  let at = info.length + tracks.length
  for (let i = 0; i < chunks.length;) {
    // A new cluster starts at each key frame, so players can seek to it.
    const start = ms(chunks[i])
    const blocks = []
    do {
      const c = chunks[i++]
      const block = bytes(0x81, u16(ms(c) - start))
      blocks.push(
        c.alpha
          ? el(
              0xa0,
              el(0xa1, block, 0, c.data),
              el(0x75a1, el(0xa6, num(0xee, 1), el(0xa5, c.alpha))),
              // A block without a reference is a key frame.
              ...(c.key ? [] : [el(0xfb, u16(ms(chunks[i - 2]) - ms(c)))])
            )
          : el(0xa3, block, c.key ? 0x80 : 0, c.data)
      )
    } while (i < chunks.length && !chunks[i].key)
    const cluster = el(0x1f43b675, num(0xe7, start), ...blocks)
    cues.push(el(0xbb, num(0xb3, start), el(0xb7, num(0xf7, 1), num(0xf1, at))))
    clusters.push(cluster)
    at += cluster.length
  }
  const index = el(0x1c53bb6b, ...cues)
  const segment = bytes(uint(0x18538067), vint(at + index.length))
  return new Blob([header, segment, info, tracks, ...clusters, index], { type: 'video/webm' })
}
