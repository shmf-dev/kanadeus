import { $, tag, action, safe, modal, message, writingNote } from './ui.js'
import { roles, maxRevisions, nextStage } from '../kit/src/studio.js'
// Enabled only by the loopback server. The offline editions never fetch a project.
const token = document.querySelector('meta[name="kanadeus-local"]')?.content
async function api(name, data = {}) {
  const body = JSON.stringify(data)
  // Let small draft updates finish across navigation. Artwork uploads and
  // large note previews must use the normal transport.
  const keepalive = name === 'save' && body.length <= 16000
  const r = await fetch('/api/' + name, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Kanadeus': token },
    body,
    keepalive,
  })
  const value = await r.json()
  if (!r.ok)
    throw Object.assign(Error(value.error || 'Restart the local studio and reload.'), { status: r.status })
  return value
}
export async function thumbnail(a) {
  const img = new Image()
  img.src = a.data
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = 168
  canvas.height = 204
  const ctx = canvas.getContext('2d')
  const scale = Math.min(168 / img.width, 204 / img.height)
  ctx.fillStyle = '#e2eee5'
  ctx.fillRect(0, 0, 168, 204)
  ctx.drawImage(
    img,
    (168 - img.width * scale) / 2,
    (204 - img.height * scale) / 2,
    img.width * scale,
    img.height * scale
  )
  return canvas.toDataURL('image/jpeg', 0.86)
}
const key = (a) => a.hash || a.id
function snapshot(j) {
  // Never resend the original and every take just to change a note.
  const refs = new Map()
  function split(a) {
    if (!a) return null
    const { data, layers, ...meta } = a
    refs.set(key(a), { data, layers })
    return meta
  }
  const job = structuredClone({
    ...j,
    source: split(j.source),
    sheet: split(j.sheet),
    takes: j.takes.map(split),
  })
  const signature = JSON.stringify(job)
  return { job, refs, signature }
}
const newFile = () => ({ id: crypto.randomUUID(), version: 0 })
const progressTitles = {
  waiting: 'Request ready',
  working: 'In progress',
  paused: 'Needs attention',
  ready: 'Delivery ready',
  error: 'Check the handoff',
}
const fileTitle = (j) =>
  j.source?.name
    .replace(/\.png$/i, '')
    .trim()
    .slice(0, 70) || 'Untitled commission'

export function createLibrary({ current, showJob, deliver, flush, onProgress, leavePreview }) {
  if (!token) return null
  let lastSaved = '',
    item = newFile(),
    stored = new Set(),
    tail = Promise.resolve(),
    busy = false,
    blocked = false,
    latest = null
  const line = $('saveState'),
    panel = $('progress')
  function serial(fn) {
    const result = tail.then(fn)
    tail = result.catch(() => {})
    return result
  }
  const defaultTagline = $('tagline').textContent
  function heading() {
    $('tagline').textContent = item.title || defaultTagline
    $('tagline').title = item.title || ''
    $('commission-title').textContent = item.title || 'New commission'
  }
  function label() {
    heading()
    line.textContent = item.version ? 'Saved in library' : 'Local studio'
    history.replaceState(null, '', location.pathname + (item.version ? '#' + item.id : ''))
  }
  function set(next) {
    const was = item.ticket
    const changed = next.id !== item.id
    item = next
    if (changed || item.ticket !== was) {
      blocked = false
      $('recentUpdates').open = false
      status()
    }
    heading()
  }
  function status(progress) {
    latest = progress
    panel.hidden = !item.ticket || !current().order
    $('advice').hidden = true
    if (panel.hidden) return onProgress()
    if (progress) {
      const { state, message, at } = progress
      panel.dataset.state = state
      $('activity').textContent =
        progressTitles[state] +
        (at ? ' · ' + new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '')
      $('detail').textContent = message
      const recent = progress.recent || []
      $('recentUpdates').hidden = !recent.length
      $('recentUpdates').querySelector('ol').replaceChildren(...recent.map(t => tag('li', t)))
      $('retry').hidden = state !== 'error'
      onProgress()
    } else status({ state: 'waiting', message: 'Paste the request into your desktop agent to begin.' })
  }
  function updates() {
    return {
      ticket: item.ticket,
      state: latest?.state,
      phase: latest?.phase,
      total: (item.elapsed || 0) + (latest?.elapsed || 0),
      since: latest?.state === 'working' && Number.isSafeInteger(latest.elapsed) ? latest.at : null,
      timed: Number.isSafeInteger(latest?.elapsed) || item.elapsed > 0,
      history: [...(item.previews || []), ...(latest?.previews || [])],
    }
  }
  const pending = new Map()
  function preview({ ticket, key }) {
    const name = item.id + '/' + ticket + '/' + key
    if (!pending.has(name)) {
      pending.set(name, api('preview', { id: item.id, ticket, key })
        .then(result => result.data).finally(() => pending.delete(name)))
    }
    return pending.get(name)
  }
  function save(j, isCurrent, receipt = null) {
    if (!j.source && !j.fields.direction && !j.directionDraft && !item.version) {
      label()
      return Promise.resolve()
    }
    const id = item.id
    const { job, refs, signature } = snapshot(j)
    const shot = j.source
    return serial(async () => {
      if (receipt && (item.id !== id || item.ticket !== receipt))
        throw Error('This delivery no longer belongs to the active request. Reopen its project.')
      if (item.id !== id) return
      if (lastSaved === signature && !receipt) {
        if (isCurrent()) label()
        return
      }
      const body = { id, version: item.version, title: fileTitle(j), job, receipt, uploads: {} }
      for (const [k, a] of refs) if (!stored.has(k)) body.uploads[k] = a
      if (shot && !stored.has(key(shot))) body.thumb = await thumbnail(shot)
      const updated = await api('save', body)
      lastSaved = signature
      set(updated)
      stored = new Set(refs.keys())
      if (isCurrent()) label()
    })
  }
  function detach() {
    lastSaved = ''
    set(newFile())
    stored.clear()
    label()
  }
  async function conflict() {
    try {
      await flush()
      return false
    } catch (e) {
      if (e.status !== 409) throw e
      return true
    }
  }
  async function open(id) {
    if (
      (await conflict()) &&
      !confirm('Discard unsaved edits in this tab and open the library copy? Cancel to save a project file first.')
    )
      return
    const { job, record } = await api('open', { id })
    await showJob(job)
    blocked = false
    const { signature, refs } = snapshot(current())
    lastSaved = signature
    set(record)
    stored = new Set(refs.keys())
    label()
    status()
    $('modal').close()
  }
  async function browse(first = false) {
    const stale = !first && (await conflict())
    const rows = await api('list')
    if (!rows.length && first) return
    const shelf = tag('div', '', 'shelf')
    const controls = tag('div', '', 'shelfActions')
    const search = tag('input', '')
    search.type = 'search'
    search.placeholder = 'Find a character'
    search.setAttribute('aria-label', 'Find a character')
    controls.append(search)
    if (!stale) controls.append(
      action(
        'New commission',
        () => {
          $('modal').close()
          $('new').click()
        },
        'primary'
      )
    )
    const results = tag('div', '', 'shelfList')
    const render = () => {
      const views = []
      for (const row of rows.filter((r) =>
        r.title.toLowerCase().includes(search.value.trim().toLowerCase())
      )) {
        const card = tag('div', '', 'shelfRow')
        const pick = action('', () => open(row.id), 'character')
        pick.disabled = !!row.broken
        if (row.thumb) {
          const img = tag('img', '')
          img.src = row.thumb
          img.alt = ''
          pick.append(img)
        } else pick.append(tag('span', '✎', 'draftIcon'))
        const caption = tag('span', '', 'caption')
        const title = tag('strong', row.title)
        if (row.id === item.id) title.append(tag('small', 'Open', 'here'))
        const date = new Date(row.updated).toLocaleString([], {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
        const count = (n, name) => n + ' ' + name + (n === 1 ? '' : 's')
        const phase = row.stage + (row.progress ? ' · ' + progressTitles[row.progress.state] : '')
        caption.append(
          title,
          tag('span', row.broken ? 'Check the character folder' : phase),
          tag(
            'small',
            row.broken ? row.id : [date, count(row.takes, 'take'), count(row.notes, 'note')].join(' · ')
          )
        )
        pick.append(caption)
        const rename = action(
          'Rename',
          () => {
            // An editor in the row works where the page cannot open a prompt.
            const field = tag('input', '')
            field.value = row.title
            field.setAttribute('aria-label', 'Character name')
            const back = () => {
              render()
              results.querySelector('[data-rename="' + row.id + '"]')?.focus()
            }
            const save = safe(async () => {
              const value = field.value.trim()
              if (value && value !== row.title)
                try {
                  const updated = await api('rename', { id: row.id, title: value, version: row.version })
                  if (row.id === item.id) set(updated)
                  Object.assign(row, updated)
                  warning.textContent = ''
                } catch (e) {
                  warning.textContent = e.message
                  return
                }
              back()
            })
            const form = tag('form', '', 'renameRow')
            const cancel = tag('button', 'Cancel', 'link')
            cancel.type = 'button'
            cancel.onclick = back
            form.append(field, tag('button', 'Save', 'secondary'), cancel)
            form.onsubmit = (e) => {
              e.preventDefault()
              save()
            }
            // Escape leaves the field, not the library.
            form.onkeydown = (e) => {
              if (e.key !== 'Escape') return
              e.preventDefault()
              back()
            }
            card.replaceChildren(form)
            field.select()
          },
          'link'
        )
        rename.dataset.rename = row.id
        rename.disabled = !!row.broken || (row.id === item.id && row.version !== item.version)
        card.append(pick, rename)
        views.push(card)
      }
      results.replaceChildren(
        ...(views.length
          ? views
          : [
              tag(
                'p',
                rows.length
                  ? 'No matching characters.'
                  : 'Choose an illustration to start. Your commissions will appear here automatically.'
              ),
            ])
      )
    }
    const warning = tag('p', '', 'shelfError')
    const importButton = action(
      'Import a .kanadeus file',
      () => {
        $('modal').close()
        $('open').click()
      },
      'link'
    )
    search.oninput = render
    render()
    if (stale) shelf.append(tag('p',
      'This project changed in another tab. Close the library and use Save project file to keep your edits, or open the newer copy below.',
      'shelfError'
    ))
    shelf.append(controls, results, warning)
    if (!stale) shelf.append(importButton)
    modal('Character library', shelf)
  }
  async function request(text, header, parts, manual, included) {
    if (current().draft.trim()) throw Error('Keep your draft first to include it in the request.')
    await flush()
    const {
      record,
      folder,
      request,
      outdated,
      differences = [],
    } = await serial(() => api('request', { id: item.id, version: item.version, text }))
    set(record)
    if (outdated) {
      return modal(
        'Your brief has changed',
        'The active request still has the earlier notes and takes. Pause the agent in chat, then choose Stop waiting on the desk before copying a new request.',
        action('Back to desk', () => $('modal').close(), 'primary')
      )
    }
    included()
    const path = tag('code', folder, 'workFolder')
    const note = tag('p', 'Open this folder in your coding agent. Paste the request into chat.')
    note.append(path)
    if (differences.length) {
      const warning = tag(
        'p',
        'Check these instructions before copying. They differ from the current kit or could not be verified. Your edits are preserved.',
        'shelfError'
      )
      warning.append(tag('code', differences.join(', ')))
      parts.push(warning)
    }
    const copy = action(
      'Copy request',
      async () => {
        try {
          await navigator.clipboard.writeText(request)
          $('modal').close()
          message('Request copied. Paste it in your agent chat.')
        } catch {
          more.open = true
          area.focus()
          area.select()
        }
      },
      'primary'
    )
    const more = tag('details', '', 'technical')
    const area = tag('textarea', '')
    area.value = request
    area.readOnly = true
    area.rows = 5
    area.setAttribute('aria-label', 'Request for agent')
    more.append(tag('summary', 'Read the request'), area)
    const other = tag('details', '', 'technical zipOptions')
    other.append(tag('summary', 'Use a ZIP instead'), ...manual)
    const bar = tag('div', '', 'handoffAction')
    bar.append(copy)
    modal(
      header,
      ...parts,
      note,
      tag(
        'p',
        'Copying stays local. When you send the request, your agent can share files with its provider and charge your account.'
      ),
      bar,
      tag(
        'p',
        'Come back here to see previews and review the rig. Your agent may ask to install tools on the first run.',
        'packStatus'
      ),
      more,
      other
    )
  }

  function deliveryError(ticket, error) {
    if (item.ticket !== ticket) return
    blocked = true
    status({ ...latest, state: 'error', message: error.message })
  }

  async function poll() {
    if (!item.ticket || busy || blocked || !current().order || current().page !== 'review') return
    const { id, ticket } = item
    busy = true
    try {
      const event = await api('status', { id, ticket })
      if (ticket !== item.ticket) return
      if (latest?.at !== event.at || latest?.state !== event.state || latest?.phase !== event.phase ||
          latest?.message !== event.message || latest?.previews?.length !== event.previews?.length) status(event)
      if (event.state !== 'ready' || $('modal').open || !$('rigLab').hidden) return
      if (writingNote()) {
        const waiting = 'Delivery ready. Finish your note or leave the note area to review it.'
        if ($('detail').textContent !== waiting) $('detail').textContent = waiting
        return
      }
      await safe(async () => {
        if (ticket !== item.ticket || $('modal').open || !$('rigLab').hidden || current().page !== 'review') return
        try {
          await flush()
          if (ticket !== item.ticket) return
          const data = await api('result', { id, ticket })
          await leavePreview()
          if (data.reply?.role === 'artReview' || data.reply?.role === 'motionReview') {
            const note = tag('p', data.reply.notes)
            const recipient = current().order.specialists && roles[data.reply.returnTo]
            const title = recipient
              ? 'Return to ' + recipient.title.toLowerCase()
              : data.reply.outcome === 'revise'
                ? 'Request another take'
                : 'Approve this take'
            blocked = true
            status({
              ...latest,
              state: 'ready',
              message: 'Your reviewer left a recommendation. Choose View advice before deciding.',
            })
            $('advice').hidden = false
            if (data.reply.outcome === 'revise' && nextStage(current().order).used >= maxRevisions) {
              modal('No revisions left', note,
                'Keep this advice for your records. Close it and choose Stop waiting to decide on the current take.')
              return
            }
            modal(
              'Reviewer suggests a ' + (data.reply.outcome === 'revise' ? 'revision' : 'pass'),
              note,
              'You can use this recommendation or close it to decide yourself.',
              action(
                title,
                async () => {
                  $('modal').close()
                  if (item.ticket !== ticket) return
                  try {
                    await flush()
                    await deliver(data, ticket)
                  } catch (e) {
                    deliveryError(ticket, e)
                  }
                },
                'primary'
              )
            )
            return
          }
          await deliver(data, ticket)
        } catch (e) {
          deliveryError(ticket, e)
        }
      }, writingNote)()
    } catch (e) {
      if (ticket === item.ticket) status({ ...latest, state: 'error', message: e.message })
    } finally {
      busy = false
    }
  }
  $('retry').onclick = safe(async () => {
    await flush()
    blocked = false
    poll()
  })
  $('advice').onclick = () => {
    blocked = false
    poll()
  }
  $('cancelRequest').onclick = safe(async () => {
    if (
      !item.ticket ||
      !confirm(
        'Withdraw this request? The studio will ignore late results. Stop any running work separately in your agent chat.'
      )
    )
      return
    await flush()
    if (!item.ticket) return
    await leavePreview()
    const next = await serial(() =>
      api('cancel', { id: item.id, ticket: item.ticket, version: item.version })
    )
    set(next)
    message('Request withdrawn. Prepare a fresh brief when ready.')
  })
  async function start() {
    document.body.classList.add('connected')
    $('library').hidden = false
    $('library').onclick = safe(() => browse())
    $('clear').hidden = true
    $('workspaceHint').textContent =
      'Iki rig · Saved on this PC. Your coding agent may share artwork with its provider and incur charges. '
    const id = location.hash.slice(1)
    if (id) {
      try {
        await open(id)
      } catch (e) {
        message(e.message)
        label()
        await browse(true)
      }
    } else {
      label()
      await browse(true)
    }
    setInterval(poll, 1300)
    poll()
  }
  return { start, save, detach, request, updates, preview }
}
