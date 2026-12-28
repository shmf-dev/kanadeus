import { renderReview } from './review.js'
import { progress, stopClock } from './progress.js'
import { lesson } from './resources.js'
import { $, tag, action, message, safe, modal, download, getAsset, focusDesk, showNote } from './ui.js'
import { createLibrary } from './library.js'
import { previews } from './previews.js'
import { welcome } from './lesson.js'
import { showInventory, compareDetails } from './inspect.js'
import { showBrief } from './brief.js'
import { notesZip } from './handoff.js'
import { savePsd } from './psd.js'
import * as stage from './stage.js'
import {
  initial,
  earlierNote,
  orderFrom,
  sameBrief,
  local,
  bundle,
  restore,
  validateProject,
  readArt,
  reviewTarget,
  checkTake,
  paintingAt,
} from './project.js'
import { bindIntake } from './intake.js'
import { angleSources, anglePrompt } from '../kit/src/commission.js'
import { faceScores, faceSummary } from '../kit/src/blind.js'
import {
  handoff,
  maxRevisions,
  nextStage,
  roles,
  stagesFor,
  paints,
  lastPainting,
  rigs,
  lastRig,
} from '../kit/src/studio.js'

let job = initial(),
  autosave = true,
  wait,
  selected
const assets = () => [job.source, ...job.takes].filter(Boolean)
const find = (id) => assets().find((a) => a.id === id)
const isReview = () => job.page === 'review'
const step = () => (job.order?.workflow === 'studio' ? nextStage(job.order) : null)
const samples = previews({
  library: () => desk,
  original: () => job.source,
  async restore() {
    await stage.load(selected)
    labels(selected)
    renderAnchor()
  },
})
function syncPreviews() {
  if (desk && isReview() && selected)
    samples.update(!job.draft && !job.pin && (!job.takes.length || samples.active()))
}
// A report can be the last one for a while. Catch up when the client
// leaves the inspector or closes a dialog, without waiting for another.
$('leaveLab').addEventListener('click', syncPreviews)
$('modal').addEventListener('close', syncPreviews)
const desk = createLibrary({
  current: () => job,
  flush: () => persist(true),
  deliver,
  leavePreview: samples.leave,
  onProgress() {
    if (!isReview() || !selected) return
    renderStep(true)
    syncPreviews()
  },
  async showJob(data) {
    await displayProject(await validateProject(data))
    savedNumber = editNumber
  },
})
// A keepalive request can finish small drafts on navigation. For larger
// saves the client should get a chance to stay until the library confirms.
let editNumber = 0,
  savedNumber = 0
let deliveryWrite
window.addEventListener('beforeunload', (event) => {
  if (savedNumber === editNumber) return
  event.preventDefault()
  event.returnValue = true
})
async function persist(strict = false, snapshot) {
  clearTimeout(wait)
  wait = null
  if (!autosave) return
  // A late note can flush on pagehide while the receipt is in flight.
  // Snapshot only after we know which version owns the project.
  if (deliveryWrite) await deliveryWrite.catch(() => {})
  const edit = editNumber
  if (desk) {
    try {
      await desk.save(snapshot ?? job, () => edit === editNumber)
      savedNumber = Math.max(savedNumber, edit)
    } catch (e) {
      $('saveState').textContent = 'Save failed · Export a copy'
      if (strict) throw e
      message(e.message)
    }
    return
  }
  try {
    await local('put', snapshot ?? job)
    savedNumber = Math.max(savedNumber, edit)
    if (edit === editNumber && autosave) $('saveState').textContent = 'Draft saved locally'
  } catch (e) {
    if (e.status === 409) pauseForConflict(e)
    else $('saveState').textContent = 'Save a file to keep this session'
    if (strict) throw e
  }
}
function pauseAutosave() {
  autosave = false
  $('clear').textContent = 'Resume autosave'
  $('saveState').textContent = 'Session only'
}
function pauseForConflict(error) {
  if (!autosave) return
  pauseAutosave()
  // Even an unedited tab can now hold the only copy of its revision.
  // A successful save after resuming will mark it safe to close again.
  savedNumber = -1
  const warn = () => {
    if (autosave) return
    if ($('modal').open) return $('modal').addEventListener('close', warn, { once: true })
    modal(
      error.cleared ? 'Another tab cleared the local copy' : 'Another tab has a newer copy',
      'Autosave is paused here. Save a project file before leaving this tab to keep your work.',
      error.cleared
        ? 'Resume autosave to save this project locally again.'
        : 'Reload to open the newer copy. Resume autosave replaces it with this one.',
      action('Save project file', save, 'primary')
    )
  }
  warn()
}
function changed(immediate = false) {
  editNumber++
  if (!autosave) return
  $('saveState').textContent = 'Saving locally…'
  if (immediate) {
    void persist()
    return
  }
  clearTimeout(wait)
  wait = setTimeout(persist, 280)
}
window.addEventListener('pagehide', () => {
  if (wait) persist()
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden && wait) persist()
})
$('clear').onclick = safe(async () => {
  if (autosave) {
    if (
      !confirm(
        'Remove the local copy and pause autosave? This tab stays open. Save a project file to keep your work.'
      )
    )
      return
    clearTimeout(wait)
    wait = null
    try {
      await local('delete')
    } catch (e) {
      if (e.status === 409) return pauseForConflict(e)
      // The pending save was canceled. Respect the request to clear the copy.
      if (savedNumber !== editNumber) $('saveState').textContent = 'Unsaved · Save project file'
      throw e
    }
    pauseAutosave()
  } else {
    if (!confirm('Resume autosave? This project will replace any local copy saved by another tab.')) return
    await local('claim')
    autosave = true
    $('clear').textContent = 'Clear local copy'
    await persist()
  }
})
$('dark').onclick = () => {
  $('dark').setAttribute('aria-pressed', document.documentElement.classList.toggle('dark'))
}
$('more').onclick = () =>
  modal(
    'Studio options',
    ...['new', 'dark', 'guide'].map((id, i) =>
      action(['New project', 'Switch light and dark', 'Studio guide'][i], () => {
        $('modal').close()
        $(id).click()
      })
    )
  )
$('close').onclick = () => $('modal').close()
function guideLine(label, body) {
  const line = tag('p', '', 'guideLine')
  line.append(tag('strong', label), ' ' + body)
  return line
}

function setup() {
  const steps = tag('ol', '', 'handoffSteps')
  const add = (before, label, after) => {
    const item = tag('li', before)
    if (label) item.append(tag('strong', label), after)
    steps.append(item)
  }
  add('Add your PNG and direction. Choose ', 'Prepare brief', '.')
  if (desk) {
    add('In your agent, open the folder shown in the brief.')
    add('Choose ', 'Copy request', '. Paste it into the agent chat.')
    add('Keep the launcher open. Your files appear in the PC library.')
  } else {
    add('Choose ', 'Download kit and brief', '. Extract the ZIP.')
    add('In your agent, open the folder that contains ', 'brief.txt', '.')
    add('Choose ', 'Copy agent request', '. Paste it into the agent chat.')
    add('Choose ', 'Import take', '. For Artist self-review, select the drawing and rig together or separately.')
  }
  modal(
    desk ? 'PC library setup' : 'ZIP setup',
    $('handoffDiagram').content.cloneNode(true),
    guideLine('Before you start', 'On the Node.js download page at nodejs.org/en/download, choose 24.x LTS from the version menu and install it with npm. Sign in to a coding agent such as Codex or Claude Code.'),
    guideLine('Workspace', 'Studio.html uses ZIPs and manual imports. Start Kanadeus.cmd opens the PC library for live previews and automatic collection. You start the agent in either case.'),
    steps,
    'The first install can require internet access. Check your provider’s privacy settings and fees before you send artwork.'
  )
}
$('setup').onclick = setup
$('expectations').onclick = () =>
  modal(
    'Before you commission',
    guideLine('Redraw', 'Your agent paints new layers from your PNG. Lines and details can change. Match illustration keeps the full frame.'),
    guideLine('Keep pixels', 'This experimental option keeps visible pixels and fills hidden areas. Check for gaps on turns.'),
    guideLine('Movement', 'Try a glance or blink first. New poses can require extra drawings.'),
    guideLine('Export', 'This beta makes Iki rigs. It cannot export Cubism or VTube Studio models.'),
    guideLine('Permission', 'Use art you can adapt and share. Agree on AI use and credit with the artist or client.'),
    guideLine('Privacy and cost', 'Your agent or image service can send art and notes to its provider. Time and part targets do not cap charges.')
  )
$('guide').onclick = () =>
  modal(
    'At the drawing desk',
    desk
      ? guideLine('Library', 'Resume a project or choose a PNG. Each project has its own work folder.')
      : guideLine('Your project', 'Choose a PNG. Use Save project file to move your review to another device.'),
    guideLine('Review', 'Artist self-review covers the drawing and rig in one request. Choose Check with me to approve the drawing first.'),
    ...(desk ? [guideLine('Artist previews', 'Select a detail to look closer. Pick an earlier preview to pause updates on the canvas. Follow latest returns to live progress. The PC library keeps these previews when you export.')] : []),
    guideLine('Compare', 'Choose Split. Drag the divider to compare the take with the original.'),
    guideLine('Inspect rig', 'Move across the green stage to guide the eyes during idle motion. Try a gesture or move a slider. Back to desk restores your review.'),
    guideLine('Revise', 'Pause and use the left or right arrow on the timeline to move by 0.01 seconds. Pin a detail and choose Keep note.'),
    guideLine('Finish', 'Choose Accept & finish on the rig you want to keep. Export your project or start a new commission.'),
    desk
      ? 'Stop waiting withdraws the request here. Stop your agent in chat too.'
      : 'Use Import take for a .layers.json drawing, a PNG or an .iki rig.',
    action('Setup guide', setup, 'link'),
    ...(lesson ? [action('Replay Kanade’s lesson', () => {
      $('modal').close()
      $('meet').click()
    }, 'link')] : [])
  )
const compact = matchMedia('(max-width:800px), (max-height:510px)')
const { showFields, formState } = bindIntake(() => job, changed, !!desk)
function confirmReplace() {
  return (
    desk ||
    (!job.source && !job.notes.length && !job.fields.direction && !job.directionDraft && !job.draft) ||
    confirm('Replace this working copy? Save a project file first if you want to keep it.')
  )
}
function choose(id, fn) {
  $(id).onchange = safe(async (e) => {
    const files = Array.from(e.target.files)
    e.target.value = ''
    if (files.length) await fn(id === 'inputProof' ? files : files[0])
  })
}
// Keep ownership of the old library entry until the new stage loads.
async function displayProject(next) {
  const old = job
  try {
    job = next
    await show()
  } catch (e) {
    job = old
    await show()
    throw e
  }
}
async function replaceProject(next, previous) {
  if (desk && previous) await persist(true, previous)
  await displayProject(next)
  if (previous) desk?.detach()
  changed()
}
async function upload(file) {
  if (/\.iki$/i.test(file.name))
    throw Error('To share a rig, use Open project with a .kanadeus file. To import an .iki, prepare a brief with the original PNG and choose Import take in Studio.html.')
  const source = await readArt(file, 'original')
  if ((job.source || job.notes.length || job.draft) && !confirmReplace()) return
  await replaceProject(
    { ...initial(), source, fields: job.fields, directionDraft: job.directionDraft },
    job.source ? job : null
  )
}
$('pick').onclick = $('replace').onclick = () => $('inputArt').click()
choose('inputArt', upload)
$('anglePrompt').onclick = () => {
  const area = tag('textarea', '')
  area.readOnly = true
  area.rows = 9
  area.value = anglePrompt(job.angles)
  area.setAttribute('aria-label', '9-angle drawing request')
  modal(
    '9 angles · ' + angleSources[job.angles],
    job.angles === 'codex'
      ? 'Attach your original in Codex and paste this request. Use the built-in imagegen skill.'
      : 'Paste this prompt directly in Nano Banana only if you agree to send the illustration and accept the provider’s cost. Kanadeus never submits it.',
    area,
    action(
      'Copy drawing request',
      async () => {
        try {
          await navigator.clipboard.writeText(area.value)
          $('modal').close()
          message('Drawing request copied')
        } catch {
          area.focus()
          area.select()
        }
      },
      'primary'
    ),
    action('Save reference.png', () => getAsset(job.source, 'reference.png'), 'link'),
    'Check the face, hair and hat against your original. Attach the sheet here to include it with the next brief.'
  )
}
$('angleImport').onclick = () => $('inputAngles').click()
choose('inputAngles', async (file) => {
  const sheet = await readArt(file, 'angles')
  if (sheet.id === job.source.id) throw Error('Attach a separate sheet of nine views.')
  job.sheet = sheet
  formState()
  changed()
  $('anglePreview').click()
})
$('anglePreview').onclick = () => {
  const img = tag('img', '')
  img.src = job.sheet.data
  img.alt = 'Nine-angle reference sheet'
  img.style.width = '100%'
  modal(
    '9-angle guide',
    img,
    'Check each row from screen left to right. The chin should rise in the top row and drop in the bottom row. Watch for mirrored accessories or changes to the fringe.',
    action('Save sheet', () => getAsset(job.sheet, 'angles.' + job.sheet.ext), 'link')
  )
}
$('angleRemove').onclick = () => {
  delete job.sheet
  formState()
  changed()
}
document.ondragover = (e) => {
  if (!e.dataTransfer.types.includes('Files')) return
  e.preventDefault()
  if (document.querySelector('dialog[open]')) return
  $('dropHint').textContent = isReview() ? 'Drop a drawing or Iki rig' : 'Drop your illustration'
  $('dropHint').hidden = false
}
document.ondragleave = (e) => {
  if (!e.relatedTarget) $('dropHint').hidden = true
}
const receiveFile = safe((files) => {
  if (job.accepted || samples.active()) throw Error('Return to review before importing a take.')
  if (isReview()) return importTakes(files)
  if (files.length !== 1) throw Error('Choose one PNG to start your commission.')
  return upload(files[0])
})
document.ondrop = (e) => {
  // Drag data is accessible only during the drop event.
  e.preventDefault()
  $('dropHint').hidden = true
  const files = Array.from(e.dataTransfer.files)
  if (files.length && !document.querySelector('dialog[open]')) receiveFile(files)
}
$('new').onclick = safe(async () => {
  if (confirmReplace()) {
    await replaceProject(initial(), job)
    $('options').open = false
  }
})
$('open').onclick = () => $('inputProject').click()
choose('inputProject', async (f) => {
  const next = await restore(await f.text())
  if (!confirmReplace()) return
  await replaceProject(next, job)
})
async function save() {
  const name = job.source?.name
    .replace(/\.png$/i, '')
    .replace(/[\\/:*?"<>|]/g, '-')
    .trim()
  const file = (name || 'Kanadeus') + '.kanadeus'
  // A download can be canceled or blocked. Only a confirmed save clears the exit warning.
  download(file, await bundle(job), 'application/json')
  message('Download started. Check your downloads for ' + file + '.')
}
$('save').onclick = safe(save)
$('back').onclick = safe(async () => {
  job.page = 'commission'
  await show()
  changed()
})
function originalReview() {
  const fields = Object.fromEntries(Object.keys(initial().fields).map((key) => [key, job.order[key]]))
  return { ...job, fields, directionDraft: '', page: 'review' }
}
$('revertBrief').onclick = safe(async () => {
  if (!job.order || !confirm('Discard edits to the direction and settings and return to the original review?')) return
  await replaceProject(originalReview())
  $('heading').focus()
})
$('prepare').onclick = safe(async () => {
  if (!job.source) return
  if (!$('parts').validity.valid) {
    $('options').open = true
    requestAnimationFrame(() => $('parts').reportValidity())
    return
  }
  const same = sameBrief(job)
  let previous
  let review = job
  if (!same) {
    const next = orderFrom(job.fields)
    if (desk && job.order) {
      if (
        !confirm(
          'Start a separate commission with these changes? The previous takes and reviews stay in your library.'
        )
      )
        return
      // Intake autosaves edits. Restore the old order before saving the fork.
      previous = originalReview()
    } else if (
      job.order &&
      !confirm(
        'Changed the brief? Starting a new review will clear its earlier takes and replies. Save first to keep them.'
      )
    )
      return
    review = {
      ...initial(),
      fields: job.fields,
      order: next,
      source: job.source,
      angles: job.angles,
      sheet: job.sheet,
    }
  }
  await replaceProject({ ...review, page: 'review' }, previous)
  if (!same) {
    await brief()
    // Prepare brief disappears on entry. Give the keyboard a place to continue.
    if ($('modal').open) $('modal').addEventListener('close', () => $('heading').focus(), { once: true })
  }
})
function positionText(p) {
  if (!p) return ''
  const time = (p.neutral ? 'Neutral' : p.seconds.toFixed(2) + ' s') +
    (p.physics === false ? ' · Physics off' : '')
  if (p.x == null) return time
  const { x, y } = stage.artworkPoint(p, find(p.asset), job.source)
  return time + ' · ' + Math.round(x * 100) + '%, ' + Math.round(y * 100) + '%'
}
function fileLabel(a) {
  if (!a) return 'Take'
  if (job.order?.workflow !== 'one-shot' || a.kind === 'original') return a.name
  const group = job.takes.filter((t) => t.kind === a.kind)
  const version = group.length > 1 ? ' ' + (group.indexOf(a) + 1) : ''
  return (a.kind === 'rig' ? 'Rig' : 'Painting') + version + ' · ' + a.name
}
const noteLabel = (n) => fileLabel(find(n.asset)) + ' · ' + positionText(n)
const notesText = () =>
  job.notes
    .map(
      (n) =>
        '#' +
        n.number +
        ' · ' +
        noteLabel(n) +
        (n.preview ? ' · feedback/pin-' + n.number + '.png' : '') +
        '\n' +
        n.text
    )
    .join('\n\n')
function brief() {
  if (job.draft.trim())
    return modal('Keep this note?', 'Your draft will stay here if you close this window.',
      action('Keep note and continue', async () => {
        keepNote()
        await brief()
      }, 'primary'))
  return showBrief(job, step(), desk, noteLabel, () => changed(true))
}
$('brief').onclick = safe(brief)
function acceptedPainting() {
  if (!job.accepted) return []
  const index = job.takes.findIndex(t => t.id === job.accepted)
  const drawings = job.takes.filter(t => t.kind === 'drawing')
  // A local delivery always appends its painting immediately before its rig.
  // For guided runs, use the client's last approved painting.
  const decision = job.decision.findLast(d => d.outcome === 'approve' && find(d.asset)?.kind === 'drawing')
  const match = decision ? find(decision.asset) :
    job.takes.slice(0, index).findLast(t => t.kind === 'drawing') || drawings[0]
  return match ? [action('Save ' + match.name, () => getAsset(match))] : []
}
// The rig on screen goes with the painting before it, and a painting with the
// newest rig made from it.
function layered() {
  const { takes } = job
  const at = takes.indexOf(selected)
  const next = takes.findIndex((t, i) => i > at && t.kind === 'drawing')
  const painting = selected.kind === 'rig' ? takes.slice(0, at).findLast((t) => t.kind === 'drawing') : selected
  const rig = selected.kind === 'rig' ? selected :
    takes.slice(at + 1, next < 0 ? undefined : next).findLast((t) => t.kind === 'rig')
  if (!painting?.layers) return []
  return [action('Save layered PSD', async () => {
    const { blob, order } = await savePsd(painting, rig && JSON.parse(rig.data))
    download(painting.name.replace(/(\.layers)?\.[^.]*$/, '') + '.psd', blob)
    if (order === 'file')
      $('content').append(tag('p', 'This painting does not say how its layers stack. Check their order in your editor.'))
  })]
}
$('download').onclick = () =>
  modal(
    job.accepted ? 'Export project' : 'Export review',
    'Save a .kanadeus file to reopen the review, takes and notes. Keep the working folder too for editable layers, rig source and scripts.',
    action('Save project file', save, 'primary'),
    action('Save ' + selected.name, () => getAsset(selected)),
    ...layered(),
    ...acceptedPainting(),
    ...(job.notes.length
      ? [action('Save notes and pins (.zip)', () => download('Notes.zip', notesZip(notesText(), job.notes)))]
      : []),
    ...(job.order
      ? [
          action('Save commission.json', () =>
            download('commission.json', JSON.stringify(job.order, null, 2), 'application/json')
          ),
        ]
      : [])
  )
// Commit the client's choice separately from a worker's delivery receipt.
async function finishReview(accepted) {
  if (desk) await persist(true)
  if (desk?.updates().ticket) throw Error('Wait for the active request or choose Stop waiting first.')
  const next = { ...job, accepted, pin: null }
  if (desk) await desk.save(next, () => true)
  else if (autosave) await persist(true, next)
  else changed()
  job = next
  if (accepted && stage.isPaired()) stage.pair(null)
  renderStep()
  labels(selected)
  renderAnchor()
  $('rail').scrollTop = 0
  focusDesk($('heading'))
}
$('acceptRig').onclick = safe(async () => {
  const approved = job.decision.findLast(d => d.outcome === 'approve' && find(d.asset)?.kind === 'rig')
  const rig = approved ? find(approved.asset) :
    selected.kind === 'rig' ? selected : job.takes.findLast(a => a.kind === 'rig')
  if (!rig) throw Error('Import a moving rig to finish this commission.')
  if (selected !== rig) return switchTo(rig)
  if (job.draft.trim()) throw Error('Keep or clear your draft before accepting this rig.')
  if (job.order.workflow === 'one-shot' && job.notes.some(n => !earlierNote(job, n)) &&
      !confirm('Accept this rig with open notes? The notes will stay in the project.')) return
  await finishReview(rig.id)
})
$('reopenReview').onclick = safe(() => finishReview(null))
$('exportProject').onclick = () => $('download').click()
$('another').onclick = () => $('new').click()
function requestChanges() {
  focusDesk($('note'))
  showNote()
}
$('requestChanges').onclick = requestChanges
const canImport = (s, kind) =>
  !s ||
  (!s.held &&
    !s.done &&
    (kind === 'drawing'
      ? paints(s.role) || (s.role === 'artReview' && !job.order.retouch)
      : rigs(s.role) || (s.role === 'motionReview' && !job.order.specialists)))
function renderStep(progressOnly = false) {
  const parts = showInventory(selected, job.order)
  const s = step(),
    area = $('decision'),
    history = job.order?.history || []
  const updates = desk?.updates()
  progress(job, s, updates)
  const revision = renderReview(job, s, !!desk, stage.hasScene(), updates?.ticket, parts)
  // Progress reports can change the request label. They must leave the
  // current review controls, specialist selection and keyboard focus alone.
  if (progressOnly) return
  area.replaceChildren()
  const checkpoint = $('checkpoint')
  checkpoint.replaceChildren()
  checkpoint.hidden = true
  $('brief').disabled = !!(s?.done || s?.held)
  $('add').hidden = $('add').disabled = !canImport(s, 'drawing') && !canImport(s, 'rig')
  $('inputProof').multiple = !s
  if (!s) return
  if (s.held) {
    // Older projects allowed a final return that could never be assigned.
    // Undo just that decision, leaving the two completed revisions and all notes intact.
    checkpoint.hidden = false
    checkpoint.append(action('Reopen last review', async () => {
      const order = { ...job.order, history: history.slice(0, -1) }
      const previous = { ...job, order, decision: job.decision.filter(d => d.turn !== history.length) }
      const take = reviewTarget(previous)
      if (!take) throw Error('The reviewed take is missing. Export this project before starting again.')
      job = previous
      await switchTo(take)
      focusDesk($('heading'))
    }, 'primary'))
    return
  }
  if (s.done) return
  const review = roles[s.role].review,
    a = reviewTarget(job)
  if (job.order.retouch && s.role === 'artReview' && a) {
    const { proof, notes } = lastPainting(job.order)
    const before = paintingAt(job, history.findLast((t) => paints(t.role) && t.turn < s.turn - 1).turn)
    const compare = action(
      'Compare details',
      () => compareDetails(job.source, before, a, proof, notes),
      'link'
    )
    checkpoint.append(compare)
    checkpoint.hidden = false
    if (!proof.crops.some((c) => c.changed))
      area.append(
        tag('p', 'No visible change in the sampled areas. Check the artist’s notes before approving.')
      )
  }
  if (review && !a)
    area.append(
      tag(
        'p',
        s.role === 'artReview'
          ? 'Import the latest PNG painting to review it.'
          : 'Import the latest Iki rig to review it.'
      )
    )
  if (a && job.view !== a.id) {
    checkpoint.hidden = false
    checkpoint.prepend(action('Review current take', () => switchTo(a), 'primary'))
  }
  if (a && job.view === a.id) {
    const row = tag('div', '', 'row')
    const canRevise = s.used < maxRevisions
    let recipient
    if (job.order.specialists && s.role === 'motionReview') {
      const field = tag('div', '', 'row'),
        label = tag('label', 'Return to')
      recipient = tag('select')
      label.htmlFor = recipient.id = 'returnTo'
      const reasons = {
        rigger: 'Rig and joints',
        physics: 'Follow-through',
        animator: 'Acting and timing',
        facial: 'Expressions and gaze',
        retoucher: 'Linework and detail',
        artist: 'Construction',
      }
      for (const [role, reason] of Object.entries(reasons)) {
        if (!stagesFor(job.order).includes(role)) continue
        recipient.add(new Option(roles[role].title + ' · ' + reason, role))
      }
      if (job.order.facial) {
        const { proof } = lastRig(job.order)
        const reads = faceScores(proof)
        const misses = reads.some((r) => !r.onTarget)
        const result = tag('details', '', 'technical')
        result.open = misses
        result.append(
          tag(
            'summary',
            'Blind expression review · ' +
              reads.map((r) => r.hits + '/' + r.total).join(' · ') +
              (misses ? ' · check misses' : ' · rest clear')
          )
        )
        for (const [i, line] of faceSummary(proof).split('\n').entries())
          result.append(tag('p', line + ' — ' + proof.votes[i].observation))
        area.append(result)
        if (misses) recipient.value = 'facial'
      }
      if (canRevise) {
        field.append(label, recipient)
        area.append(field)
      } else recipient = null
    }
    const hasNotes = job.notes.some(n => n.asset === a.id)
    const changes = action(hasNotes ? 'Return with notes' : 'Request changes', () => {
      if (hasNotes) return verdict(a, 'revise', recipient?.value)
      requestChanges()
    }, hasNotes ? 'primary' : 'secondary')
    const approval = s.role === 'artReview' ? 'Approve drawing' : 'Approve motion'
    row.append(action(approval, () => verdict(a, 'approve'), canRevise && hasNotes ? 'secondary' : 'primary'))
    if (canRevise) row.append(changes)
    checkpoint.hidden = false
    checkpoint.prepend(row)
    if (recipient) {
      recipient.parentElement.hidden = !hasNotes
      checkpoint.prepend(recipient.parentElement)
    }
    if (canRevise && hasNotes && job.order.retouch && s.role === 'artReview')
      area.append(
        action('Return to layer artist for construction', () => verdict(a, 'revise', 'artist'), 'link')
      )
  }
  const reply = action(
    desk ? 'Load reply manually' : 'Load agent reply',
    () => $('inputReply').click(),
    desk || review ? 'link' : revision || s.role === 'artist' ? 'secondary' : 'primary'
  )
  reply.disabled = !!review && (!a || a.id !== job.view)
  area.append(reply)
}
function verdict(a, outcome, recipient) {
  const { role, turn } = step()
  const revise = outcome === 'revise'
  const notes = job.notes
    .filter((n) => n.asset === a.id)
    .map((n) => positionText(n) + ' — ' + n.text)
    .join('\n')
  if (job.draft.trim()) throw Error('Keep your draft note first so it goes with this decision.')
  if (revise && !notes) throw Error('Keep a note on this take describing the fix and how to check it.')
  const returnTo =
    recipient || (role === 'motionReview' ? 'rigger' : job.order.retouch ? 'retoucher' : 'artist')
  const record = (text) =>
    accept({
      role,
      turn,
      job: job.order.job,
      outcome,
      evidence: [a.name],
      notes: text || 'Client approved the displayed take.',
      ...(revise ? { returnTo } : {}),
    })
  if (notes.length <= 1200) {
    record(notes)
    return
  }
  const short = tag('textarea', '')
  short.maxLength = 1200
  short.rows = 4
  short.setAttribute('aria-label', 'Decision summary')
  short.value = revise
    ? 'Review the attached direction notes for this take. Fix the marked details and check the same views again.'
    : 'Client approved this take. Preserve the details in the direction notes.'
  const count = tag('small', '')
  short.oninput = () => {
    count.textContent = short.value.length + ' / 1,200 characters'
  }
  short.oninput()
  const details = tag('details', ''),
    body = tag('p', notes)
  body.style.whiteSpace = 'pre-wrap'
  details.append(tag('summary', 'Read full notes'), body)
  modal(
    'Summarize your decision',
    'The review record fits 1,200 characters. Your complete notes stay in the project and the next brief.',
    details,
    short,
    count,
    action(
      revise ? 'Confirm revision' : 'Confirm approval',
      () => {
        if (!short.value.trim()) {
          short.focus()
          return
        }
        record(short.value.trim())
        $('modal').close()
      },
      'primary'
    )
  )
}
// Prepare replies without mutating the current project. Both delivery methods
// validate the same evidence and record the same decision.
function withReply(reply, take) {
  const order = handoff(job.order, reply)
  if (nextStage(order).held)
    throw Error('No revisions left. Review the current take and approve it or export your work.')
  checkTake(job, reply, take)
  if (!roles[reply.role].review) return { ...job, order }
  const target = reviewTarget(job)
  if (!target || target.id !== job.view)
    throw Error('Select the current take and view the recommendation again.')
  const decision = {
    asset: target.id,
    hash: target.hash,
    reference: job.source.id,
    turn: reply.turn,
    outcome: reply.outcome,
  }
  return { ...job, order, decision: [...job.decision, decision] }
}
function accept(reply) {
  job = withReply(reply)
  renderStep()
  changed()
  $('rail').scrollTop = 0
  if (compact.matches) $('heading').scrollIntoView({ block: 'start' })
  $('toast').hidden = true
  focusDesk($('heading'))
}
async function readTake(file, kind) {
  const take = await readArt(file, kind)
  // Revisions with identical pixels still need distinct note anchors.
  return { ...take, turn: step()?.turn || 0, hash: take.id, id: crypto.randomUUID() }
}
async function deliver(result, ticket) {
  // Decoding the new take can also yield to a late input event. Keep
  // autosave behind the entire operation, including rollback on failure.
  deliveryWrite = applyDelivery(result, ticket)
  try {
    await deliveryWrite
  } finally {
    deliveryWrite = null
  }
}
async function applyDelivery({ reply, files }, ticket) {
  const edit = editNumber
  const takes = []
  for (const item of files) {
    const f = new File([item.data], item.name, { type: 'application/json' })
    takes.push(await readTake(f, item.name.endsWith('.iki') ? 'rig' : 'drawing'))
  }
  const last = takes.at(-1)
  // A reviewer cannot silently accept a different take or an unfinished note.
  if (reply && roles[reply.role].review && job.draft.trim())
    throw Error('Keep your draft before using a reviewer decision.')
  const next = reply ? withReply(reply, last) : { ...job }
  if (last) {
    next.takes = [...job.takes, ...takes]
    next.view = last.id
    if (!next.draft) next.pin = null
    await stage.load(last)
  }
  // One versioned save commits the files, decision and receipt together.
  // Until that succeeds the displayed project still owns its active request.
  try {
    await desk.save(next, () => edit === editNumber, ticket)
    savedNumber = Math.max(savedNumber, edit)
    // A final input event still refers to the previously selected frame.
    if (edit !== editNumber) {
      next.draft = job.draft
      next.pin = job.pin
    }
    job = next
  } catch (error) {
    if (last) await stage.load(selected)
    throw error
  }
  if (last) {
    selected = last
    labels(last)
    renderAnchor()
  }
  if (last && !step()) renderNotes()
  else renderStep()
  $('rail').scrollTop = 0
  $('toast').hidden = true
  focusDesk($('heading'))
}
choose('inputReply', async (f) => accept(JSON.parse(await f.text())))
$('add').onclick = () => $('inputProof').click()
choose('inputProof', importTakes)
async function importTakes(files) {
  if (job.accepted || samples.active()) throw Error('Return to review before importing a take.')
  const s = step()
  if (job.order?.specialists && s.role === 'motionReview')
    throw Error('Review the selected performance. Return it with notes to request a new one.')
  if (files.some(file => !/\.(?:png|iki|layers\.json)$/i.test(file.name)))
    throw Error('Import the artist’s .layers.json drawing or .iki rig. You can also review a flat PNG.')
  const kind = file => /\.iki$/i.test(file.name) ? 'rig' : 'drawing'
  if (s && files.length > 1) throw Error('Import one file for the current stage.')
  if (new Set(files.map(kind)).size !== files.length)
    throw Error('Choose one drawing and one rig, or import one file at a time.')
  // Validate both before changing the project. Open the rig regardless of picker order.
  const takes = []
  for (const file of files) {
    const type = kind(file)
    if (!canImport(s, type))
      throw Error('Import this file at the ' + (type === 'drawing' ? 'art' : 'motion') + ' step.')
    const a = await readTake(file, type)
    if (job.order?.retouch && type === 'drawing' && !a.layers)
      throw Error('Import the editable .layers.json painting for this step.')
    if (type === 'drawing') takes.unshift(a)
    else takes.push(a)
  }
  const last = takes.at(-1)
  if (desk?.updates().ticket && !confirm(
    'Importing will withdraw the active request. The studio will ignore late results. Stop any running work separately in your agent chat. Import anyway?'
  )) return
  await stage.load(last)
  job.takes.push(...takes)
  await switchTo(last, false)
  if (takes.some(a => a.kind === 'drawing' && !a.layers && a.data === job.source.data))
    message('That PNG matches your original. Ask your artist for the .layers.json drawing and .iki rig.')
}
const isSplit = () => $('hold').getAttribute('aria-pressed') === 'true'
function renderAnchor() {
  const pin = job.pin
  $('pin').textContent = nextNumber()
  $('anchor').textContent = pin
    ? (pin.neutral ? 'Draft' : 'Paused') + ' · ' + noteLabel(pin)
    : isSplit()
      ? 'Drag to compare. Turn off Split to place a pin.'
      : stage.isPaired()
        ? 'Pin the right image. Drag either view to pan both.'
        : 'Tap the artwork to pin a note. Drag to pan when zoomed in.'
  $('removePin').hidden = !pin
  $('returnPin').hidden = !pin
  $('removePin').textContent = pin?.x != null ? 'Clear pin' : 'Unlink frame'
  $('post').disabled = !job.draft.trim()
  stage.setPin(pin)
}
function returnToArt() {
  if (compact.matches) $('stage').scrollIntoView({ block: 'start' })
}
function restoreView(point) {
  const paired = point.paired === true && selected.kind !== 'original'
  if (paired !== stage.isPaired()) setPair(paired)
  stage.restorePose(point)
}
$('returnPin').onclick = safe(async () => {
  const p = job.pin
  if (!p) return
  await switchTo(find(p.asset))
  job.pin = p
  restoreView(p)
  renderAnchor()
  returnToArt()
})
const nextNumber = () => Math.max(job.lastNote || 0, 0, ...job.notes.map((n) => n.number || 0)) + 1
function renderNotes() {
  if (job.order && job.takes.length) renderStep()
  $('noteCount').textContent = job.notes.length ? '(' + job.notes.length + ')' : ''
  $('notes').replaceChildren(
    ...job.notes.map((n) => {
      const jump = async () => {
        await switchTo(find(n.asset))
        restoreView(n)
        $('pin').textContent = n.number
        stage.setPin(n.x == null ? null : n)
        returnToArt()
      }
      const edit = () => {
        const field = tag('textarea', '')
        field.value = n.text
        field.maxLength = 850
        field.rows = 4
        field.setAttribute('aria-label', 'Edit note text')
        modal(
          'Edit note ' + n.number,
          noteLabel(n),
          field,
          action(
            'Save changes',
            () => {
              if (!field.value.trim()) {
                field.focus()
                return
              }
              n.text = field.value.trim()
              n.takeCount = job.takes.length
              if (!step()) n.pending = true
              $('modal').close()
              renderNotes()
              changed(true)
            },
            'primary'
          )
        )
      }
      const remove = () => {
        if (!confirm('Delete note ' + n.number + '? Earlier review records will stay intact.')) return
        job.notes = job.notes.filter((other) => other !== n)
        renderAnchor()
        renderNotes()
        changed(true)
      }
      const item = tag('article', '', 'entry'),
        row = tag('div', '', 'row'),
        button = action('', jump, 'jump')
      const text = tag('span', n.text)
      text.append(tag('small', (earlierNote(job, n) ? 'Earlier note · Edit to resend · ' : '') + noteLabel(n)))
      button.append(tag('b', n.number), text)
      row.append(
        action(n.neutral ? 'Show pose' : 'Jump to frame', jump, 'link'),
        action('Edit', edit, 'link'),
        action('Delete', remove, 'link')
      )
      item.append(button, row)
      return item
    })
  )
}
stage.events((pin) => {
  pin.preview = stage.pinPreview(pin)
  job.pin = pin
  renderAnchor()
  changed()
  if (compact.matches) return
  $('note').focus({ preventScroll: true })
  showNote()
})
$('note').oninput = () => {
  if (!job.pin && $('note').value) {
    stage.stop()
    job.pin = { asset: selected.id, ...stage.position() }
  }
  if (!$('note').value && job.pin?.x == null) job.pin = null
  job.draft = $('note').value
  renderAnchor()
  changed()
}
$('removePin').onclick = () => {
  job.pin = null
  renderAnchor()
  changed()
}
function keepNote() {
  if (!job.draft.trim()) return
  stage.stop()
  const point = job.pin || { asset: selected.id, ...stage.position() }
  job.lastNote = nextNumber()
  job.notes.unshift({ ...point, number: job.lastNote, text: job.draft.trim(), takeCount: job.takes.length })
  const saved = job.notes[0]
  if (!step()) saved.pending = true
  job.pin = null
  job.draft = $('note').value = ''
  renderAnchor()
  renderNotes()
  $('pin').textContent = saved.number
  stage.setPin(saved)
  if (compact.matches) $('note').blur()
  if (reviewTarget(job)?.id === selected.id && !$('checkpoint').hidden) {
    $('checkpoint').scrollIntoView({ block: 'nearest' })
    focusDesk($('checkpoint').querySelector('select, button.primary'))
  }
  changed(true)
  syncPreviews()
}
$('post').onclick = safe(keepNote)
const views = { original: 'original', drawn: 'drawing', animated: 'rig' }
function labels(a) {
  stage.split(null)
  const heading = {
    original: 'Original',
    drawing: 'Drawing',
    rig: stage.hasScene() ? 'Your scene' : 'Test motion',
  }[a.kind]
  $('type').textContent = heading
  $('sceneTitle').textContent = a.name
  $('sceneTitle').title = a.name
  if (!isReview()) return
  $('stage').classList.toggle(
    'hasRig',
    assets().some((v) => v.kind === 'rig')
  )
  $('takeRow').hidden = !job.takes.length
  const original = job.source
  const warn = job.order?.frame === 'source' && a.kind !== 'original' &&
    Math.abs((a.width * original.height) / (a.height * original.width) - 1) > 0.005
  $('frameWarning').hidden = !warn
  $('frameWarning').textContent = warn
    ? 'Different framing. This take is ' + a.width + ' × ' + a.height +
      ' and the original is ' + original.width + ' × ' + original.height +
      '. Switch to Original to check the edges before keeping it.'
    : ''
  $('take').replaceChildren(
    ...assets().map((v, i) => {
      const role =
        job.order?.specialists &&
        v.kind === 'rig' &&
        (job.order.history[v.turn - 1]?.role || step().role)
      return new Option(
        (i && job.order?.workflow !== 'one-shot' && job.takes.some(t => t.id !== v.id && t.name === v.name)
          ? 'Take ' + i + ' · ' : '') +
          (rigs(role) ? roles[role].title + ' · ' : '') +
          fileLabel(v),
        v.id,
        false,
        v.id === a.id
      )
    })
  )
  $('compare').hidden = assets().length <= 1
  for (const [id, kind] of Object.entries(views)) {
    const b = $(id),
      file = assets().findLast((t) => t.kind === kind)
    b.hidden = !file
    b.setAttribute('aria-pressed', kind === a.kind)
    b.onclick = safe(() => {
      if (kind !== a.kind) return switchTo(file)
    })
  }
  $('hold').disabled = $('pair').disabled = a.kind === 'original'
  if (stage.isPaired()) setPair(a.kind !== 'original')
}
async function switchTo(a, load = true) {
  if (!a) return
  if (load && a.id !== selected?.id) await stage.load(a)
  selected = a
  job.view = a.id
  if (job.pin && job.pin.asset !== a.id) {
    if (job.draft) {
      $('note').value = job.draft
      message('Draft stays pinned to ' + find(job.pin.asset).name)
    } else job.pin = null
  }
  labels(a)
  if (!load && !step()) renderNotes()
  else renderStep()
  renderAnchor()
  changed()
  // Commit a selected view before the next interaction. Imported takes are
  // instead saved together with the agent's receipt in the delivery path.
  if (load && desk) await persist()
}
$('take').onchange = safe(() => switchTo(find($('take').value)))
function setPair(on) {
  const a = assets()[0]
  stage.pair(on ? a : null, 'Original', selected.kind === 'drawing' ? 'Drawing' : 'Live rig')
  renderAnchor()
}
$('pair').onclick = () => {
  if (isSplit()) labels(selected)
  setPair(!stage.isPaired())
}
const hold = $('hold')
hold.onclick = () => {
  const on = hold.getAttribute('aria-pressed') !== 'true'
  if (on && stage.isPaired()) setPair(false)
  stage.split(on ? assets()[0] : null)
  if (on) {
    $('type').textContent = 'Original on left'
    $('sceneTitle').textContent = 'Drag to compare'
    $('divider').setAttribute('aria-label', 'Original on left, take on right')
    if (hold.matches(':focus-visible')) $('divider').focus({ preventScroll: true })
  } else labels(selected)
  renderAnchor()
}
async function show() {
  stopClock()
  stage.dismissInspector()
  samples.reset()
  const review = isReview()
  if (stage.isPaired()) stage.pair(null)
  $('commission').hidden = review
  $('review').hidden = !review
  $('stage').classList.toggle('review', review || !!job.source)
  $('stage').classList.toggle('studying', review)
  $('stage').classList.toggle('hasRig', review && assets().some((v) => v.kind === 'rig'))
  $('rail').classList.toggle('reviewing', review)
  const full = job.fields.frame === 'full'
  $('face').hidden = $('boots').hidden = !review || !full
  $('fit').classList.toggle('labeled', review && full)
  $('new').hidden = !(review || job.source)
  $('compare').hidden = !review
  selected = review ? find(job.view) || assets()[0] : job.source
  showFields()
  $('welcome').hidden = !!selected
  if (!selected) {
    stage.stop()
    $('rail').scrollTop = 0
    window.scrollTo(0, 0)
    return
  }
  await stage.load(selected, { frame: 'full', reference: review ? assets()[0] : null })
  labels(selected)
  stage.setPin(null)
  if (review) {
    job.view = selected.id
    if (job.pin?.asset === selected.id) restoreView(job.pin)
    $('note').value = job.draft
    renderStep()
    renderAnchor()
    renderNotes()
    if (desk) syncPreviews()
  }
  $('rail').scrollTop = 0
  window.scrollTo(0, 0)
}
async function start() {
  welcome(lesson, !!desk, setup)
  if (desk) {
    await show()
    await desk.start()
    document.body.dataset.ready = 'true'
    return
  }
  try {
    const saved = await local('get')
    if (saved != null) {
      job = await validateProject(saved)
      $('saveState').textContent = 'Restored local copy'
    } else $('saveState').textContent = 'Local browser workspace'
    await show()
  } catch (e) {
    // Do not overwrite a damaged working copy on the next keystroke.
    job = initial()
    pauseAutosave()
    await show()
    modal(
      'Could not restore the local copy',
      e.message,
      'Open a saved .kanadeus file or start a new commission. Autosave is paused to preserve the previous copy. Use Save to keep your work.'
    )
  }
  document.body.dataset.ready = 'true'
}
start().catch((err) => {
  console.error(err)
  modal(
    'Unable to open the desk',
    err.message,
    'Try a recent browser with graphics acceleration enabled.'
  )
})
