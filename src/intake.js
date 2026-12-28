import { $, tag, modal } from './ui.js'
import { orderFrom, sameBrief } from './project.js'
import { frames } from '../kit/src/commission.js'
import { stagesFor, roles } from '../kit/src/studio.js'

const target = (f) => frames[f.frame][f.chibi ? 'chibi' : 'parts']

const milestones = {
  director: 'Your agent returns a plan for the layers and movement.',
  artist: 'See the first still drawing beside your original.',
  retoucher: 'Check the refined lines and details.',
  artReview: 'Approve the likeness or request corrections.',
  rigger: 'First motion. Play the rig and check the turns and blinks.',
  physics: 'Watch the hair and fabric settle.',
  animator: 'See the moment you described in your brief.',
  facial: 'Check the gaze, mouth and expressions.',
  motionReview: 'Approve the performance or pin a change.',
  delivery: 'Verify the final files and save your project.',
}

function showRoute(stages, connected) {
  const list = tag('ol', '', 'handoffSteps')
  for (const role of stages) {
    const item = tag('li', '')
    item.append(tag('strong', roles[role].review ? 'Your turn. ' : roles[role].title + '. '), milestones[role])
    list.append(item)
  }
  modal(
    stages.length + ' stages with your agent',
    connected
      ? 'Copy each request into your agent chat. Replies appear here automatically.'
      : 'Give your agent one brief at a time. Load each reply here, starting with the plan as a JSON file.',
    list,
    'You decide at each review. You can ask a reviewer for advice. Revisions take extra agent time.'
  )
}

export function bindIntake(current, changed, connected) {
  const inputs = {
    frame: 'frame',
    time: 'minutes',
    parts: 'parts',
    direction: 'direction',
    workflow: 'workflow',
  }
  const artwork = () => document.querySelector('[name=artwork]:checked').value
  const pixels = document.querySelector('[name=artwork][value=cutout]')
  function syncExperiments() {
    pixels.disabled = !$('experiments').open && !pixels.checked
    $('pixelState').hidden = !pixels.checked
  }
  $('experiments').ontoggle = syncExperiments
  $('options').ontoggle = () => {
    if ($('options').open) $('options').scrollIntoView({ block: 'nearest' })
  }
  const directionLimit = 400
  let lastRoute
  function describeRoute(fields, continuing) {
    const route = continuing ? 'resume' : fields.workflow === 'one-shot' ? 'single' : fields.artwork
    if (route === lastRoute) return
    lastRoute = route
    const button = $('seeStages')
    button.hidden = continuing || route === 'single'
    if (button.hidden) {
      button.textContent = ''
      $('firstResult').textContent = continuing
        ? 'Return to your saved takes and notes.'
        : 'Recommended for beginners · Drawing and rig in one brief. You choose the final take.'
      return
    }
    const stages = stagesFor(orderFrom(fields))
    $('firstResult').textContent = 'You approve the drawing and motion. Send one request per agent step. First motion at step ' + (stages.indexOf('rigger') + 1) + '.'
    button.textContent = 'View ' + stages.length + ' stages'
    button.onclick = () => showRoute(stages, connected)
  }

  function formState() {
    const job = current()
    const f = job.fields
    $('chibi').disabled = f.artwork === 'cutout'
    syncExperiments()
    $('pixelHelp').hidden = f.artwork !== 'cutout'
    $('scopeHint').hidden = f.artwork === 'cutout'
    $('scopeHint').textContent = f.frame === 'source'
      ? 'Project settings · Framing and 9 angles'
      : 'Use a separate reference for new hand poses.'
    $('preset').textContent = [
      frames[f.frame].name,
      f.parts + ' parts',
      f.minutes ? f.minutes + ' min' : 'No time limit',
      ...(job.angles ? ['9 angles'] : []),
    ].join(' · ')
    const length = $('direction').value.length,
      excess = length - directionLimit
    $('directionCount').textContent =
      excess > 0
        ? 'Shorten by ' +
          excess +
          ' character' +
          (excess === 1 ? '' : 's') +
          ' · ' +
          length +
          ' / ' +
          directionLimit
        : length + ' / ' + directionLimit
    $('direction').setAttribute('aria-invalid', excess > 0)
    $('prepare').disabled = !job.source || excess > 0
    const continuing = !!sameBrief(job)
    $('revertBrief').hidden = !job.order || (continuing && !job.directionDraft)
    $('prepareLabel').textContent = continuing ? 'Return to review' : 'Prepare brief'
    describeRoute(f, continuing)
    $('pick').hidden = !!job.source
    $('loaded').hidden = !job.source
    $('filename').textContent = job.source?.name || ''
    $('anglesBox').hidden = !job.source
    $('angles').value = job.angles || ''
    $('angles').disabled = !!job.sheet
    $('angleTools').hidden = !job.angles
    $('anglePrompt').hidden = !!job.sheet || job.angles === 'existing'
    $('angleImport').hidden = !!job.sheet
    $('anglePreview').hidden = $('angleRemove').hidden = !job.sheet
    $('angleInfo').textContent = job.sheet
      ? job.sheet.name + ' · ' + job.sheet.width + ' × ' + job.sheet.height + ' · For measurements only.'
      : job.angles === 'nano'
        ? 'Review the upload and cost before sending anything to Nano Banana. Attach your square PNG or JPEG here.'
        : job.angles === 'codex'
          ? 'Copy the request into Codex with your original. Attach the square PNG or JPEG here. Nothing runs automatically.'
          : job.angles === 'existing'
            ? 'Attach a square PNG or JPEG with nine head views. The original still defines the likeness.'
            : ''
  }
  function showFields() {
    const job = current()
    const f = job.fields
    for (const [key, field] of Object.entries(inputs)) $(key).value = f[field]
    if (job.directionDraft) $('direction').value = job.directionDraft
    $('chibi').checked = f.chibi
    for (const radio of document.querySelectorAll('[name=artwork]'))
      radio.checked = f.artwork === radio.value
    $('experiments').open = f.artwork === 'cutout'
    formState()
  }
  $('commission').oninput = (e) => {
    const job = current()
    const f = job.fields,
      prior = target(f)
    if (e.target === $('angles')) job.angles = $('angles').value
    f.artwork = artwork()
    if (f.artwork === 'cutout') $('chibi').checked = false
    f.chibi = $('chibi').checked
    f.frame = $('frame').value
    f.minutes = +$('time').value
    const direction = $('direction').value
    if (direction.length > directionLimit) job.directionDraft = direction
    else {
      delete job.directionDraft
      f.direction = direction
    }
    f.workflow = $('workflow').value
    if (prior === f.parts && e.target !== $('parts') && prior !== target(f)) $('parts').value = target(f)
    if ($('parts').validity.valid) f.parts = +$('parts').value
    // Commit discrete choices on selection. Keep typed edits debounced.
    formState()
    changed(connected && e.target.matches('select,input[type=radio],input[type=checkbox]'))
  }
  $('parts').onchange = () => {
    if (!$('parts').validity.valid) {
      $('parts').reportValidity()
    }
  }
  return { showFields, formState }
}
