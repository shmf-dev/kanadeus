// The desktop page is the shared studio plus the exporter. The Windows page
// starts from studio.js and leaves this out. See scripts/build.mjs.
import { viewed } from './studio.js'
import { showExport } from './export.js'
import { savePsd } from './psd.js'
import { saveInochi } from './inochi.js'
import { rigShot } from './stage.js'
import { $, tag, action, download } from './ui.js'

// The rig on screen goes with the painting before it, and a painting with the
// newest rig made from it.
function layered() {
  const { selected, takes } = viewed()
  const at = takes.indexOf(selected)
  const next = takes.findIndex((t, i) => i > at && t.kind === 'drawing')
  const painting = selected.kind === 'rig' ? takes.slice(0, at).findLast((t) => t.kind === 'drawing') : selected
  const rig = selected.kind === 'rig' ? selected :
    takes.slice(at + 1, next < 0 ? undefined : next).findLast((t) => t.kind === 'rig')
  return painting?.layers && { painting, model: rig && JSON.parse(rig.data) }
}
async function layeredFile({ painting, model }) {
  const { blob, order } = await savePsd(painting, model)
  download(painting.name.replace(/(\.layers)?\.[^.]*$/, '') + '.psd', blob)
  if (order === 'file')
    $('content').append(tag('p', 'This painting does not say how its layers stack. Check their order in your editor.'))
}

async function puppetFile({ name, model }) {
  const { blob, notes } = await saveInochi(model)
  download(name.replace(/\.[^.]*$/, '') + '.inp', blob)
  $('content').append(tag('p', ['The puppet is experimental. Check it before you use it.', ...notes].join(' ')))
}

// The studio has just filled its export panel. Put these after "Save <take>".
$('download').addEventListener('click', () => {
  const place = $('content').children[1]
  const shot = rigShot(),
    stack = layered()
  if (shot) place.after(action('Save Inochi2D puppet (experimental)', () => puppetFile(shot)))
  if (stack) place.after(action('Save layered PSD', () => layeredFile(stack)))
  if (shot) place.after(action('Save image or video', () => showExport(shot)))
})
