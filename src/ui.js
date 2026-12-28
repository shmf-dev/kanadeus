const $ = (id) => document.getElementById(id)
const icons = {
  library: 'M3 4h4v16H3zM10 4h3v16h-3zM15 5l3-1 4 15-3 1z',
  more: 'M4 12h1m6 0h1m6 0h1M4 13h1m6 0h1m6 0h1',
  plus: 'M4 12h16M12 4v16',
  minus: 'M4 12h16',
  open: 'M3 19V5h7l2 3h9v3M3 19l3-8h16l-3 8H3Z',
  save: 'M4 4h13l3 3v13H4ZM8 4v6h8V4M8 20v-6h8v6',
  moon: 'M20.7 15.4A9 9 0 0 1 8.6 3.3 9 9 0 1 0 20.7 15.4Z',
  help: 'M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0M9 9a3 3 0 1 1 5 2c-1 1-2 1-2 3M12 17h.1',
  fit: 'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6M8 8h8v8H8Z',
  restart: 'M4 10a8 8 0 1 1 1 7M4 4v6h6',
  compare: 'M12 2v20M8 5H3v14h5M16 5h5v14h-5M16 9h5m-5 3h5m-5 3h5',
  back: 'M10 5l-7 7 7 7M3 12h18',
  down: 'M12 2v13m-5-5 5 5 5-5M4 15v5h16v-5',
  send: 'M2 9l20-7-7 20-4-9ZM11 13 22 2',
  close: 'M5 5l14 14M5 19 19 5',
  play: 'M6 4l13 8-13 8Z',
}
for (const node of document.querySelectorAll('[data-icon]'))
  node.outerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + icons[node.dataset.icon] + '"/></svg>'
$('stars').innerHTML = [
  [104, 212, 1],
  [539, 104, 0.68],
  [555, 567, 0.75],
  [74, 533, 0.52],
  [636, 341, 0.47],
  [181, 92, 0.42],
  [130, 623, 0.75],
  [614, 459, 0.59],
]
  .map(
    ([x, y, s]) =>
      '<path transform="translate(' +
      x +
      ' ' +
      y +
      ') scale(' +
      s +
      ')" d="M0-16Q2-2 14 0Q2 2 0 16Q-2 2-14 0Q-2-2 0-16" fill="currentColor"/>'
  )
  .join('')
function tag(name, text, cls = '') {
  const el = document.createElement(name)
  el.className = cls
  el.textContent = text
  return el
}
function action(label, handler, cls = 'secondary') {
  const el = tag('button', label, cls)
  el.onclick = safe(handler)
  return el
}
let timer
function message(text) {
  $('toast').textContent = text
  $('toast').hidden = false
  clearTimeout(timer)
  timer = setTimeout(() => ($('toast').hidden = true), 4800)
}
// Serialize file changes and rig loads. A second engine load supersedes the first.
let queue = Promise.resolve()
// The desk cannot receive focus until the current file action releases it.
export function focusDesk(el) {
  const focus = () => el?.focus({ preventScroll: true })
  if (document.querySelector('main').inert) queue.then(focus)
  else focus()
}
// The desk scrolls apart from the artwork. Show the note together with its
// actions. If both cannot fit, keep the field itself in view.
export function showNote() {
  for (const el of [document.querySelector('.noteActions'), $('note')])
    el.scrollIntoView({ block: 'nearest' })
}
// Polling can finish while someone types. Check again when the queue actually runs,
// before making the desk inert (which removes focus from its active field).
// activeElement also remembers the editor when the client switches to agent chat.
export const writingNote = () => !!document.activeElement?.closest('#note, .noteActions')
const safe =
  (fn, skip) =>
  (...args) => {
    queue = queue.then(async () => {
      if (skip?.()) return
      const lock = document.querySelector('main')
      try {
        lock.inert = true
        await fn(...args)
      } catch (e) {
        message(e.message)
      } finally {
        lock.inert = false
      }
    })
    return queue
  }
function modal(title, ...parts) {
  $('modalTitle').textContent = title
  $('content').replaceChildren(...parts.map((p) => (typeof p === 'string' ? tag('p', p) : p)))
  $('modal').showModal()
  $('modal').scrollTop = 0
}
function download(name, data, type = 'text/plain') {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
function getAsset(a, name = a.name) {
  if (a.layers)
    download(
      name,
      JSON.stringify({ format: 'kanadeus-layers-1', painting: a.data, layers: a.layers }),
      'application/json'
    )
  else if (a.kind === 'rig') download(name, a.data, 'application/json')
  else
    download(
      name,
      new Blob([Uint8Array.from(atob(a.data.split(',')[1]), (c) => c.charCodeAt(0))], {
        type: a.ext === 'jpg' ? 'image/jpeg' : 'image/png',
      })
    )
}

export { $, tag, action, message, safe, modal, download, getAsset }
