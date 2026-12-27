// The desktop page is the shared studio plus the exporter. The Windows page
// starts from studio.js and leaves this out. See scripts/build.mjs.
import './studio.js'
import { showExport } from './export.js'
import { rigShot } from './stage.js'
import { $, action } from './ui.js'

// The studio has just filled its export panel. Put this after "Save <take>".
$('download').addEventListener('click', () => {
  const shot = rigShot()
  if (shot) $('content').children[1].after(action('Save image or video', () => showExport(shot)))
})
