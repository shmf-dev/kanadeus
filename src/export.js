// Draw a finished rig away from the desk and save it as an image or a video.
// Every frame is posed by time, so a slow computer never drops one.
import { IkiPlayer } from '@ikijs/engine'
import { poseAt, duration } from '../kit/src/acting.js'
import { rehearse, extraScenes } from '../kit/src/dynamics.js'
import { mp4, webm } from './media.js'
import { census, mapper, writer } from './gif.js'
import { $, tag, modal, download } from './ui.js'

const longest = 4096
const stopped = () => new DOMException('Stopped', 'AbortError')
// A hidden window slows timers down. Messages keep their pace.
const breathe = () =>
  new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => {
      port1.close()
      resolve()
    }
    port2.postMessage(0)
  })

function canvasOf(width, height, options) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return { canvas, ctx: options && canvas.getContext('2d', options) }
}

async function painter(model, width, height) {
  const { canvas } = canvasOf(width, height)
  // The engine sizes its buffer from the layout. This canvas has none, so
  // answer with the exact size. The half pixel survives rounding at any scale.
  for (const [key, size] of [['clientWidth', width], ['clientHeight', height]])
    Object.defineProperty(canvas, key, { get: () => (size + 0.5) / (window.devicePixelRatio || 1) })
  const player = new IkiPlayer(canvas)
  const result = await player.load(model)
  if (result.failedTextures.length) {
    player.destroy()
    throw Error('Could not load the rig textures.')
  }
  return {
    canvas,
    draw(values) {
      for (const [id, v] of values) player.setParameter(id, v)
      player.renderFrame()
      if (canvas.width !== width || canvas.height !== height || canvas.getContext('webgl2').isContextLost())
        throw Error('The graphics driver stopped drawing. Try a smaller size.')
    },
    close() {
      player.destroy()
      canvas.getContext('webgl2').getExtension('WEBGL_lose_context')?.loseContext()
    },
  }
}

async function track(codecs, settings, options) {
  if (typeof VideoEncoder === 'undefined') throw Error('This window cannot encode video.')
  let config
  for (const codec of codecs) {
    const { supported } = await VideoEncoder.isConfigSupported({ ...settings, codec }).catch(() => ({}))
    if (!supported) continue
    config = { ...settings, codec }
    break
  }
  if (!config) throw Error('This video size is not supported here. Try a smaller one.')
  const chunks = []
  let failure, details, wake
  const encoder = new VideoEncoder({
    output(chunk, meta) {
      details ??= meta?.decoderConfig
      const data = new Uint8Array(chunk.byteLength)
      chunk.copyTo(data)
      chunks.push({ data, time: chunk.timestamp, key: chunk.type === 'key' })
    },
    error(e) {
      failure = Error('Could not encode the video. ' + e.message)
      wake?.()
    },
  })
  encoder.configure(config)
  return {
    chunks,
    details: () => details,
    async add(frame, keyFrame) {
      try {
        if (failure) throw failure
        encoder.encode(frame, { keyFrame, ...options })
      } finally {
        frame.close()
      }
      // Uncompressed frames are large. Never let them pile up.
      while (!failure && encoder.encodeQueueSize > 3)
        await new Promise((resolve) => {
          wake = resolve
          encoder.addEventListener('dequeue', resolve, { once: true })
        })
      if (failure) throw failure
    },
    async finish(count) {
      try {
        await encoder.flush()
      } catch (e) {
        throw failure ?? e
      }
      if (chunks.length !== count) throw Error('The encoder skipped a frame. Try a lower frame rate.')
    },
    close: () => encoder.state !== 'closed' && encoder.close(),
  }
}

// Standard video color: BT.709 at limited range, half-size color planes.
// Browsers convert canvases at full range, which some players show too dark.
const colorSpace = { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false }
const luma = (px, i) => 16.5 + 0.18259 * px[i] + 0.61423 * px[i + 1] + 0.06201 * px[i + 2]
function planes(pixels, width, height) {
  const count = width * height,
    half = width / 2
  const out = new Uint8Array(count * 1.5)
  const u = count,
    v = count * 1.25
  for (let y = 0; y < height; y += 2)
    for (let x = 0; x < width; x += 2) {
      const top = y * width + x,
        low = top + width
      const a = top * 4,
        b = low * 4
      out[top] = luma(pixels, a)
      out[top + 1] = luma(pixels, a + 4)
      out[low] = luma(pixels, b)
      out[low + 1] = luma(pixels, b + 4)
      const red = pixels[a] + pixels[a + 4] + pixels[b] + pixels[b + 4]
      const green = pixels[a + 1] + pixels[a + 5] + pixels[b + 1] + pixels[b + 5]
      const blue = pixels[a + 2] + pixels[a + 6] + pixels[b + 2] + pixels[b + 6]
      const at = (y / 2) * half + x / 2
      out[u + at] = 128.5 + (-0.10064 * red - 0.33857 * green + 0.43922 * blue) / 4
      out[v + at] = 128.5 + (0.43922 * red - 0.39894 * green - 0.04027 * blue) / 4
    }
  return out
}

// Video compresses color separately from transparency. Spread the artwork's
// own colors outward, or black from the empty background creeps into its edge.
function spreader(width, height) {
  const { canvas, ctx } = canvasOf(width, height, { willReadFrequently: true })
  const steps = [4, 16, 64].map((n) =>
    canvasOf(Math.max(1, Math.round(width / n)), Math.max(1, Math.round(height / n)), { willReadFrequently: true })
  )
  return (source) => {
    ctx.globalCompositeOperation = 'copy'
    ctx.drawImage(source, 0, 0)
    const art = ctx.getImageData(0, 0, width, height).data
    let from = canvas
    ctx.globalCompositeOperation = 'destination-over'
    for (const { canvas: small, ctx: c } of steps) {
      c.globalCompositeOperation = 'copy'
      c.drawImage(from, 0, 0, small.width, small.height)
      from = small
    }
    for (const step of steps) ctx.drawImage(step.canvas, 0, 0, width, height)
    const color = ctx.getImageData(0, 0, width, height).data
    // One full plane of transparency, then two neutral color planes.
    const alpha = new Uint8Array((width * height * 3) / 2).fill(128)
    for (let i = 0, p = 3; p < art.length; i++, p += 4) {
      alpha[i] = art[p]
      if (art[p] === 255) {
        color[p - 3] = art[p - 3]
        color[p - 2] = art[p - 2]
        color[p - 1] = art[p - 1]
      }
    }
    return { color, alpha }
  }
}

// Returns the rig's controls at any second of a scene.
function actor(shot, scene) {
  const pose = rehearse(shot.model, poseAt, duration, scene)
  return (t) => {
    const values = pose(t, shot.simulate)
    return shot.model.parameters.map((p) => [p.id, values[p.id.slice(5)] ?? p.default])
  }
}
function backdrop(width, height, background) {
  const { canvas, ctx } = canvasOf(width, height, { alpha: false, willReadFrequently: true })
  return {
    read(source) {
      ctx.fillStyle = background
      ctx.fillRect(0, 0, width, height)
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(source, 0, 0, width, height)
      return ctx.getImageData(0, 0, width, height).data
    },
  }
}

export async function saveImage(shot, { width, height }) {
  const art = await painter(shot.model, width, height)
  try {
    art.draw(shot.values)
    const blob = await new Promise((resolve) => art.canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw Error('Could not create the image. Try a smaller size.')
    return blob
  } finally {
    art.close()
  }
}

export async function saveVideo(shot, { width, height, fps, scene, background, signal, progress }) {
  // Both formats store color at half size.
  width = Math.max(2, Math.round(width / 2) * 2)
  height = Math.max(2, Math.round(height / 2) * 2)
  const act = actor(shot, scene)
  const art = await painter(shot.model, width, height)
  const tracks = []
  try {
    const rate = width * height * fps
    const settings = { width, height, framerate: fps, latencyMode: 'quality' }
    const flat = background && backdrop(width, height, background)
    const spread = !background && spreader(width, height)
    if (background)
      tracks.push(
        await track(['avc1.640034', 'avc1.640033', 'avc1.4d0033', 'avc1.42e033'], {
          ...settings, bitrate: Math.round(rate * 0.15), avc: { format: 'avc' },
        })
      )
    else {
      const codecs = ['vp09.00.61.08', 'vp09.00.51.08']
      tracks.push(await track(codecs, { ...settings, bitrate: Math.round(rate * 0.12) }))
      // Any loss here shows as haze over an empty background.
      tracks.push(await track(codecs, { ...settings, bitrateMode: 'quantizer' }, { vp9: { quantizer: 4 } }))
    }
    const count = Math.round(duration * fps)
    for (let i = 0; i < count; i++) {
      if (signal?.aborted) throw stopped()
      art.draw(act(i / fps))
      const time = { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) }
      const picture = (data, space) =>
        new VideoFrame(data, { format: 'I420', codedWidth: width, codedHeight: height, colorSpace: space, ...time })
      const key = i % (fps * 2) === 0
      if (background) {
        await tracks[0].add(picture(planes(flat.read(art.canvas), width, height), colorSpace), key)
      } else {
        const { color, alpha } = spread(art.canvas)
        await tracks[0].add(picture(planes(color, width, height), colorSpace), key)
        await tracks[1].add(picture(alpha), key)
      }
      progress?.((i + 1) / count)
      await breathe()
    }
    for (const t of tracks) await t.finish(count)
    if (signal?.aborted) throw stopped()
    const { description } = tracks[0].details()
    const chunks = tracks[0].chunks
    if (background) return mp4({ width, height, fps, chunks, description: new Uint8Array(description), colorSpace })
    const mask = tracks[1].chunks
    // Players decode both pictures together, so their key frames must agree.
    if (chunks.some((c, i) => c.time !== mask[i].time || c.key !== mask[i].key))
      throw Error('The encoder separated color from transparency. Save an MP4 instead.')
    return webm({ width, height, fps, colorSpace, chunks: chunks.map((c, i) => ({ ...c, alpha: mask[i].data })) })
  } finally {
    for (const t of tracks) t.close()
    art.close()
  }
}

// GIF times frames in hundredths of a second, so 20 per second is exact.
const gif = { longest: 640, fps: 20 }
export async function saveGif(shot, { scene, background, signal, progress }) {
  const scale = Math.min(1, gif.longest / Math.max(shot.width, shot.height))
  const width = Math.max(1, Math.round(shot.width * scale)),
    height = Math.max(1, Math.round(shot.height * scale))
  const act = actor(shot, scene)
  // Drawing at twice the size keeps thin lines smooth.
  const art = await painter(shot.model, width * 2, height * 2)
  try {
    const flat = backdrop(width, height, background)
    const count = duration * gif.fps
    const frame = async (i) => {
      if (signal?.aborted) throw stopped()
      art.draw(act(i / gif.fps))
      const pixels = flat.read(art.canvas)
      await breathe()
      return pixels
    }
    const colors = census()
    for (let i = 0; i < count; i += 5) {
      colors.add(await frame(i))
      progress?.((i / count) * 0.15)
    }
    const palette = colors.palette(255, [1, 3, 5].map((i) => parseInt(background.slice(i, i + 2), 16)))
    const map = mapper(palette)
    const file = writer(width, height, palette, 100 / gif.fps)
    for (let i = 0; i < count; i++) {
      file.add(map(await frame(i), width))
      progress?.(0.15 + (0.85 * (i + 1)) / count)
    }
    return file.finish()
  } finally {
    art.close()
  }
}

function choice(label, options) {
  const row = tag('label', label, 'row')
  const select = document.createElement('select')
  select.append(...options.map(([text, value]) => new Option(text, value)))
  row.append(select)
  row.hidden = options.length < 2
  return { row, select }
}

export function showExport(shot) {
  const stem = shot.name.replace(/\.[^.]*$/, '') || 'Character'
  const full = Math.max(shot.width, shot.height)
  const sizes = [...new Set([1080, 2160, longest, full])]
    .filter((n) => n <= Math.min(full, longest))
    .sort((a, b) => a - b)
    .map((n) => [Math.round((shot.width * n) / full), Math.round((shot.height * n) / full)])
  const size = choice('Size', sizes.map(([w, h], i) => [w + ' × ' + h, i]))
  const scene = choice('Scene', [
    [shot.model.motions?.Rehearsal?.[0]?.duration === duration ? 'Your scene' : 'Test motion', 'Rehearsal'],
    ...extraScenes(shot.model).map((id) => [id.slice(6).replaceAll('_', ' '), id]),
  ])
  const rate = choice('Frames per second', [['60', 60], ['30', 30]])
  const color = tag('label', 'MP4 and GIF background', 'row')
  const background = document.createElement('input')
  background.type = 'color'
  background.value = '#ffffff'
  color.append(background)
  const status = tag('p', '')
  status.setAttribute('role', 'status')
  const bar = document.createElement('progress')
  bar.hidden = true
  bar.setAttribute('aria-label', 'Export progress')
  let running
  // Keep long exports outside the desk's file queue.
  const button = (label, ending, make, cls = 'secondary') => {
    const el = tag('button', label, cls)
    el.onclick = async () => {
      const [width, height] = sizes[size.select.value]
      const control = (running = new AbortController())
      const quit = () => control.abort()
      $('modal').addEventListener('close', quit, { once: true })
      fields.disabled = true
      stop.hidden = bar.hidden = false
      bar.removeAttribute('value')
      status.textContent = 'Drawing every frame. Keep this panel open.'
      try {
        const blob = await make({
          width, height, fps: +rate.select.value, scene: scene.select.value, signal: control.signal,
          progress: (done) => (bar.value = done),
        })
        if (control.signal.aborted) throw stopped()
        download(stem + ending, blob)
        status.textContent = 'Saved ' + stem + ending + ' · ' + (blob.size / 1e6).toFixed(1) + ' MB'
      } catch (e) {
        status.textContent = control.signal.aborted ? 'Stopped. Nothing was saved.' : e.message
      } finally {
        $('modal').removeEventListener('close', quit)
        fields.disabled = false
        stop.hidden = bar.hidden = true
      }
    }
    return el
  }
  const stop = tag('button', 'Stop', 'secondary')
  stop.onclick = () => running?.abort()
  stop.hidden = true
  const fields = document.createElement('fieldset')
  fields.className = 'export'
  fields.append(
    size.row, scene.row, rate.row, color,
    button('Save scene as MP4', '.mp4', (o) => saveVideo(shot, { ...o, background: background.value }), 'primary'),
    button('Save transparent scene as WebM', '.webm', (o) => saveVideo(shot, o)),
    button('Save scene as GIF', '.gif', (o) => saveGif(shot, { ...o, background: background.value })),
    button('Save this pose as transparent PNG', '.png', (o) => saveImage(shot, o))
  )
  modal(
    'Save image or video',
    'The scene lasts ' + duration + ' seconds and has no sound. MP4 plays almost anywhere. WebM keeps the background transparent for OBS and browsers. GIF is a small loop, up to ' + gif.longest + ' pixels at ' + gif.fps + ' frames per second.',
    fields, bar, status, stop
  )
}
