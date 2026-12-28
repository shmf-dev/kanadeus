import { commission, savedCommission, maxParts, angleBrief } from '../kit/src/commission.js'
import { nextStage, lastPainting, paints, lastRig, rigs } from '../kit/src/studio.js'
import { checkRigChange } from '../kit/src/pass.js'
import { blindProof } from '../kit/src/blind.js'
const verify = (ok, msg) => {
  if (!ok) throw new Error(msg)
}
export async function digest(text) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')
}
export async function asset(name, kind, data) {
  if (kind === 'rig') {
    verify(data.length < 50000000, 'Keep the model under 50 MB.')
    const obj = JSON.parse(data)
    verify(
      Array.isArray(obj.parts) &&
        obj.parts.length > 0 &&
        obj.parts.length <= 1000 &&
        obj.parameters?.length &&
        obj.textures?.length &&
        obj.textures.every(
          (t) => typeof t.source === 'string' && t.source.startsWith('data:image/png;base64,')
        ),
      'Choose an Iki model with embedded PNG textures.'
    )
    const { width, height } = obj.canvas
    verify(width > 0 && height > 0 && width <= 4096 && height <= 4096, 'Invalid model canvas.')
    return { name, kind, data, width, height, id: await digest(data) }
  }
  const guide = kind === 'angles',
    jpeg = guide && typeof data === 'string' && data.startsWith('data:image/jpeg;base64,/9j/')
  if (!jpeg) {
    verify(
      ['original', 'drawing', 'angles'].includes(kind) &&
        typeof data === 'string' &&
        data.startsWith('data:image/png;base64,iVBORw0KGgo'),
      guide ? 'Choose a PNG or JPEG sheet.' : 'Choose a PNG illustration.'
    )
    const header = atob(data.slice(22, 54)),
      dim = (i) => header.charCodeAt(i) * 256 + header.charCodeAt(i + 1)
    verify(
      header.charCodeAt(16) + header.charCodeAt(17) + header.charCodeAt(20) + header.charCodeAt(21) ===
        0 &&
        dim(18) <= 4096 &&
        dim(22) <= 4096,
      'Use a PNG up to 4096 pixels per side.'
    )
  }
  const img = new Image()
  img.src = data
  await img.decode()
  const width = img.naturalWidth,
    height = img.naturalHeight
  if (guide)
    verify(width === height && width <= 4096, 'Choose a square 3 × 3 sheet up to 4096 pixels per side.')
  return {
    name,
    kind,
    data,
    width,
    height,
    id: await digest(data),
    ...(guide ? { ext: jpeg ? 'jpg' : 'png' } : {}),
  }
}
function validateLayers(a) {
  const layers = a.layers
  verify(
    a.kind === 'drawing' && Array.isArray(layers) && layers.length && layers.length <= maxParts,
    'Expected 1–' + maxParts + ' painted layers.'
  )
  const names = new Set()
  for (const layer of layers) {
    const { name, png, x, y, w, h } = layer
    verify(
      typeof name === 'string' && /^[a-z0-9_-]{1,120}\.png$/i.test(name) && !names.has(name),
      'Layer filenames must be unique.'
    )
    names.add(name)
    verify(
      [x, y, w, h].every(Number.isInteger) &&
        x >= 0 &&
        y >= 0 &&
        w > 0 &&
        h > 0 &&
        x + w <= a.width &&
        y + h <= a.height,
      'A layer is outside the painting.'
    )
    verify(
      typeof png === 'string' && png.startsWith('data:image/png;base64,iVBORw0KGgo'),
      'Expected an embedded layer PNG.'
    )
    const header = atob(png.slice(22, 54))
    const dim = (i) => header.charCodeAt(i) * 256 + header.charCodeAt(i + 1)
    verify(
      header.length === 24 && !dim(16) && !dim(20) && dim(18) === w && dim(22) === h,
      'Layer dimensions do not match.'
    )
  }
}
async function proofHash(a) {
  validateLayers(a)
  return digest(JSON.stringify([a.data, a.layers]))
}
export async function readArt(f, kind) {
  verify(f.size <= 50 * 1024 * 1024, 'Choose a file smaller than 50 MB.')
  if (kind === 'rig') return asset(f.name, kind, await f.text())
  if (kind === 'drawing' && /\.layers\.json$/i.test(f.name)) {
    const proof = JSON.parse(await f.text())
    verify(proof.format === 'kanadeus-layers-1', 'Choose the .layers.json painting exported by the kit.')
    const a = await asset(f.name, 'drawing', proof.painting)
    a.layers = proof.layers
    a.id = await proofHash(a)
    return a
  }
  const data = await new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onerror = () => reject(Error('Cannot read file.'))
    r.onload = () => resolve(r.result)
    const jpeg = kind === 'angles' && (f.type === 'image/jpeg' || /\.jpe?g$/i.test(f.name))
    r.readAsDataURL(new Blob([f], { type: jpeg ? 'image/jpeg' : 'image/png' }))
  })
  return asset(f.name, kind, data)
}
// A later rig supersedes feedback on an older rig, not on the drawing.
// Editing a note puts it back into the next request.
export function earlierNote(job, note) {
  // New and edited notes stay open until included in a handoff. Projects
  // from before this marker retain their existing take-count history.
  if (job.order?.workflow !== 'one-shot' || note.pending) return false
  const at = job.takes.findIndex(t => t.id === note.asset)
  const count = note.takeCount ?? at + 1
  const kind = job.takes[at]?.kind || 'rig'
  return count > 0 && job.takes.slice(count).some(t => t.kind === kind)
}
export const initial = () => ({
  format: 'kanadeus-1',
  source: null,
  takes: [],
  notes: [],
  view: '',
  page: 'commission',
  draft: '',
  pin: null,
  decision: [],
  order: null,
  fields: {
    artwork: 'redraw',
    workflow: 'one-shot',
    frame: 'source',
    chibi: false,
    minutes: 30,
    parts: 48,
    direction: '',
  },
})
export function orderFrom(c) {
  return commission({ ...c, ...(c.workflow === 'studio' ? { job: c.job || crypto.randomUUID() } : {}) })
}
export function sameBrief({ fields, order }) {
  return order && Object.keys(fields).every((key) => {
    const value = key === 'direction' ? fields.direction.trim() : fields[key]
    return value === order[key]
  })
}
export async function bundle(job) {
  const payload = JSON.stringify(job)
  // Hash and write the same snapshot even if editing continues while hashing.
  return '{"project":' + payload + ',"checksum":"' + (await digest(payload)) + '"}'
}
export async function restore(raw) {
  const { project, checksum } = JSON.parse(raw)
  verify(
    checksum === (await digest(JSON.stringify(project))),
    'This project changed outside the studio. Open an intact copy.'
  )
  return validateProject(project)
}

// Accept a freshly decoded, owned object. A PC library record and an IndexedDB
// value are already objects. Only portable files carry an envelope checksum.
export async function validateProject(p) {
  verify(
    p?.format === 'kanadeus-1' &&
      Array.isArray(p.notes) &&
      Array.isArray(p.takes) &&
      Array.isArray(p.decision) &&
      ['commission', 'review'].includes(p.page),
    'Choose a Kanadeus project.'
  )
  verify(!p.edition, 'A sample project needs the edition that created it.')
  verify(
    p.fields && typeof p.draft === 'string' && p.notes.every((n) => n && typeof n.text === 'string'),
    'This project is missing its brief or notes.'
  )
  p.fields = orderFrom(p.fields)
  delete p.fields.job
  delete p.fields.history
  delete p.fields.retouch
  delete p.fields.specialists
  delete p.fields.facial
  if (p.order) p.order = savedCommission(p.order)
  verify(
    p.page === 'commission' || (p.source && p.order),
    'Project is missing its source or commission.'
  )
  verify(!p.source || p.source.kind === 'original', 'Load a single original illustration.')
  angleBrief(p.angles, p.sheet)
  verify(!p.angles || p.source, 'Choose the original before adding an angle guide.')
  if (p.sheet) {
    const a = await asset(p.sheet.name, 'angles', p.sheet.data)
    verify(
      a.id === p.sheet.id && a.id !== p.source.id && a.ext === p.sheet.ext,
      'Check the contents of the angle guide.'
    )
    p.sheet = a
  }
  verify(
    p.takes.every(
      (a) =>
        a &&
        ['drawing', 'rig'].includes(a.kind) &&
        typeof a.id === 'string' &&
        typeof a.name === 'string'
    ),
    'A take is missing its name or type.'
  )
  const ids = new Set(p.takes.map((a) => a.id))
  verify(ids.size === p.takes.length && !ids.has(p.source?.id), 'Repeated take identifier.')
  if (p.source) ids.add(p.source.id)
  verify(!p.view || ids.has(p.view), 'The selected take is missing.')
  if (p.accepted != null) {
    verify(p.order && p.takes.some(a => a.id === p.accepted && a.kind === 'rig') &&
      (p.order.workflow === 'one-shot' || nextStage(p.order).done),
      'The accepted rig is missing or the guided review is unfinished.')
    p.view = p.accepted
  }
  for (const n of [...p.notes, p.pin].filter(Boolean)) {
    if (n.takeCount != null)
      verify(Number.isSafeInteger(n.takeCount) && n.takeCount >= 0 && n.takeCount <= p.takes.length, 'Invalid note history.')
    if (n.viewHeight != null)
      verify(Number.isSafeInteger(n.viewHeight) && n.viewHeight > 0, 'Invalid viewing height.')
    if (n.preview != null)
      verify(
        typeof n.preview === 'string' &&
          n.preview.startsWith('data:image/png;base64,iVBORw0KGgo') &&
          n.preview.length < 1200000,
        'Invalid pin preview.'
      )
    verify(
      ids.has(n.asset) &&
        [n.seconds, n.zoom, n.cx, n.cy].every(Number.isFinite) &&
        (n.x == null || [n.x, n.y].every((v) => v >= 0 && v <= 1)),
      'Invalid review note.'
    )
  }
  for (const decision of p.decision) {
    const item = p.takes.find((a) => a.id === decision.asset)
    const reply = p.order?.history?.[decision.turn - 1]
    verify(
      item &&
        item.hash === decision.hash &&
        p.source?.id === decision.reference &&
        reply &&
        reply.outcome === decision.outcome,
      'This approval no longer matches the review files.'
    )
    if (p.order?.specialists && reply.role === 'motionReview')
      verify(item === rigAt(p, reply.turn - 1), 'This decision does not match the reviewed animation.')
  }
  for (const a of [p.source, ...p.takes].filter(Boolean)) {
    const next = await asset(a.name, a.kind, a.data)
    if (a.layers) next.id = await proofHash({ ...next, layers: a.layers })
    verify(next.id === (a.hash || a.id), 'The contents of a take have changed.')
    Object.assign(a, next, { id: a.id })
  }
  if (p.order?.workflow === 'studio') for (const reply of p.order.history) checkTake(p, reply)
  return p
}
export const paintingAt = (job, turn) =>
  job.takes.findLast((a) => a.kind === 'drawing' && a.turn === turn)
const rigAt = (job, turn) => job.takes.findLast((a) => a.kind === 'rig' && a.turn === turn)
export function checkTake(job, reply, take) {
  if (paints(reply.role)) return checkPainting(job, reply, take)
  if (!job.order?.specialists || !rigs(reply.role)) return
  take ??= rigAt(job, reply.turn)
  verify(
    take?.kind === 'rig' &&
      take.turn === reply.turn &&
      take.name === reply.evidence[0].split('/').at(-1),
    'Import the .iki file named first in this reply for the current step.'
  )
  if (reply.role === 'rigger') return
  const previous = job.order.history.findLast((t) => t.turn < reply.turn && rigs(t.role))
  const before = rigAt(job, previous?.turn)
  verify(before, 'The preceding rig is missing from this project.')
  const model = JSON.parse(take.data)
  checkRigChange(reply.role, JSON.parse(before.data), model)
  if (reply.role === 'facial') blindProof(reply.proof, model, take.hash)
}
// A manual reply and an automatically collected reply must identify the same art.
export function checkPainting(job, reply, take = paintingAt(job, reply.turn)) {
  if (!job.order?.retouch || !paints(reply.role)) return
  verify(
    take?.layers && take.name === reply.evidence[0].split('/').at(-1),
    'Import the .layers.json painting named first in this reply before continuing.'
  )
  if (reply.role === 'artist') return
  const previous = job.order.history.findLast((t) => t.turn < reply.turn && paints(t.role))
  const before = paintingAt(job, previous.turn)
  const proof = reply.proof
  verify(
    proof.reference === job.source.id && proof.before === before.hash && proof.after === take.hash,
    'The comparison does not match this reference, current drawing and retouch. Rebuild it from these exact files.'
  )
  verify(
    before.width === take.width &&
      before.height === take.height &&
      before.layers.length === take.layers.length &&
      before.layers.every((l, i) => l.name === take.layers[i].name),
    'Keep the canvas, layer names and order intact during retouch.'
  )
  const [x, y, w, h] = proof.registration
  verify(
    x + w <= take.width && y + h <= take.height,
    'The original must fit inside the registered canvas.'
  )
  verify(
    proof.crops.every(({ box: [x, y, w, h] }) => x + w <= take.width && y + h <= take.height),
    'Retouch crops must be inside the painting.'
  )
}
export function reviewTarget(job) {
  if (job.order?.workflow !== 'studio') return null
  const { role, done, held, turn } = nextStage(job.order)
  if (done || held || !['artReview', 'motionReview'].includes(role)) return null
  if (job.order.retouch && role === 'artReview') return paintingAt(job, lastPainting(job.order).turn)
  if (job.order.specialists && role === 'motionReview') return rigAt(job, lastRig(job.order).turn)
  const kind = role === 'artReview' ? 'drawing' : 'rig'
  return job.takes.findLast((a) => a.kind === kind && (a.turn === turn - 1 || a.turn === turn))
}
// Store one local working copy. An exported project is always self-contained for a client job.
function getDB() {
  return new Promise((resolve, reject) => {
    // Keep the original offline database name across beta upgrades.
    const request = indexedDB.open('kanadeus-studio-studio', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('work')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}
// Every tab shares that copy. Each save and each clear stores a new revision,
// and a tab only writes over the revision it last read or wrote itself.
let db, revision
export async function local(op, p) {
  db ??= getDB().catch((err) => {
    db = null
    throw err
  })
  const connection = await db
  return new Promise((resolve, reject) => {
    const reading = op === 'get' || op === 'claim'
    const tx = connection.transaction('work', reading ? 'readonly' : 'readwrite'),
      store = tx.objectStore('work')
    const copy = op === 'get' ? store.get('last') : store.count('last')
    const latest = store.get('revision')
    let next, conflict
    // Compare and write in one transaction so no other tab can get in between.
    latest.onsuccess = () => {
      next = latest.result
      if (reading) return
      if (next !== revision) {
        conflict = Object.assign(Error('Another tab changed the local copy.'), { status: 409, cleared: !copy.result })
        return tx.abort()
      }
      next = crypto.randomUUID()
      store.put(next, 'revision')
      if (op === 'put') store.put(p, 'last')
      else store.delete('last')
    }
    tx.oncomplete = () => {
      revision = next
      resolve(copy.result)
    }
    tx.onabort = () => reject(conflict ?? tx.error ?? Error('The local copy was not changed. Try again.'))
  })
}
