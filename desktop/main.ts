// Desktop shell for the PC library. It serves the studio over a private scheme,
// so there is no TCP port, no preload script and no IPC surface for the page.
// File access is limited by the launcher (jail.sh), not by this process.
import { app, BrowserWindow, dialog, protocol, session, type Session } from 'electron'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { library } from '../local/store.mjs'

// The build supplies the same allowlisted kit as the local server.
declare const AGENT_TOOLS: Record<string, string>

const origin = 'kanadeus://studio'
const limit = 220 * 1024 * 1024
const root = path.resolve(
  process.env.KANADEUS_HOME ||
    path.join(process.env.XDG_DATA_HOME || path.join(app.getPath('home'), '.local/share'), 'kanadeus')
)
const exchange = path.resolve(process.env.KANADEUS_FILES || path.join(app.getPath('home'), 'Kanadeus'))
const key = randomBytes(32).toString('hex')

// Client artwork should not be readable by other accounts on this computer.
process.umask(0o077)
for (const dir of [root, exchange]) fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
fs.chmodSync(root, 0o700)

protocol.registerSchemesAsPrivileged([
  { scheme: 'kanadeus', privileges: { standard: true, secure: true, supportFetchAPI: true } },
])
app.enableSandbox()
// Browser state sits beside the library, so the lock below covers one library.
app.setPath('userData', path.join(root, '.desktop'))

const headers = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
}
const reply = (value: unknown, status = 200) => Response.json(value, { status, headers })

async function readBody(request: Request) {
  const parts: Uint8Array[] = []
  let count = 0
  for await (const chunk of request.body ?? []) {
    count += chunk.length
    if (count > limit) throw Object.assign(Error('Project too large for a single transfer.'), { status: 413 })
    parts.push(chunk)
  }
  const data: unknown = JSON.parse(Buffer.concat(parts).toString('utf8'))
  if (!data || typeof data !== 'object') throw Object.assign(Error('Invalid request.'), { status: 400 })
  return data
}

function studioPage() {
  const template = fs.readFileSync(path.join(import.meta.dirname, 'Studio.html'), 'utf8')
  if (!template.includes('<head>') || !template.includes('connect-src data:'))
    throw Error('Studio.html and the desktop app come from different builds.')
  return template
    .replace('<head>', '<head><meta name="kanadeus-local" content="' + key + '">')
    .replace('connect-src data:', "connect-src 'self' data:")
}

function serve(ses: Session) {
  const html = studioPage()
  const dispatch = library(root, AGENT_TOOLS)
  ses.protocol.handle('kanadeus', async (request) => {
    const url = new URL(request.url)
    if (url.host !== 'studio') return reply({ error: 'Not found.' }, 404)
    if (request.method === 'GET' && url.pathname === '/')
      return new Response(html, { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } })
    const op = /^\/api\/([a-z]+)$/.exec(url.pathname)?.[1]
    if (request.method !== 'POST' || !op) return reply({ error: 'Not found.' }, 404)
    if (request.headers.get('x-kanadeus') !== key) return reply({ error: 'Restart Kanadeus.' }, 403)
    try {
      return reply(await dispatch(op, await readBody(request)))
    } catch (e) {
      const error = e as Error & { status?: number; code?: string }
      if (error.status) return reply({ error: error.message }, error.status)
      console.warn(error.message)
      return reply(
        {
          error:
            error.code === 'ENOENT'
              ? 'Missing project file. Check the evidence paths.'
              : error instanceof SyntaxError
                ? 'Unreadable JSON. Check the submitted files.'
                : 'Could not access this project. Check the terminal for details.',
        },
        400
      )
    }
  })
}

// Downloads only land in the exchange folder and never replace a file.
function freshPath(suggested: string) {
  const name = path.basename(suggested).replace(/[\x00-\x1f\\/:*?"<>|]/g, '_').replace(/^\.+/, '') || 'download'
  const dot = name.indexOf('.', 1)
  const [stem, ext] = dot < 0 ? [name, ''] : [name.slice(0, dot), name.slice(dot)]
  for (let i = 1; ; i++) {
    const file = path.join(exchange, i === 1 ? name : stem + ' (' + i + ')' + ext)
    try {
      // Reserve the name so two downloads cannot pick the same one.
      fs.closeSync(fs.openSync(file, 'wx'))
      return file
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
    }
  }
}

function restrict(ses: Session) {
  // Only copying a request to the clipboard is needed.
  const allowed = (permission: string) => permission === 'clipboard-sanitized-write'
  ses.setPermissionRequestHandler((_contents, permission, done) => done(allowed(permission)))
  ses.setPermissionCheckHandler((_contents, permission) => allowed(permission))
  ses.setDevicePermissionHandler(() => false)
  ses.webRequest.onBeforeRequest((details, done) =>
    done({ cancel: !/^(kanadeus:\/\/studio\/|data:|blob:|devtools:)/.test(details.url) })
  )
  ses.on('will-download', (event, item) => {
    let file: string
    try {
      file = freshPath(item.getFilename())
    } catch (e) {
      event.preventDefault()
      dialog.showErrorBox('Could not save the file', (e as Error).message)
      return
    }
    item.setSavePath(file)
    item.once('done', (_event, state) => {
      if (state === 'completed') {
        console.log('Saved ' + file)
        for (const win of BrowserWindow.getAllWindows())
          void dialog.showMessageBox(win, { type: 'info', message: 'Saved', detail: file })
        return
      }
      fs.rmSync(file, { force: true })
      dialog.showErrorBox('Could not save the file', path.basename(file) + ' was not saved.')
    })
  })
}

app.on('web-contents-created', (_event, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', (event) => {
    if (new URL(event.url).origin !== origin && !event.url.startsWith(origin + '/')) event.preventDefault()
  })
  contents.on('will-attach-webview', (event) => event.preventDefault())
  // Electron ignores a page's unload warning unless the app asks the question.
  contents.on('will-prevent-unload', (event) => {
    const choice = dialog.showMessageBoxSync({
      type: 'question',
      buttons: ['Stay', 'Leave'],
      defaultId: 0,
      cancelId: 0,
      message: 'Leave without saving?',
      detail: 'Recent edits have not reached the library yet.',
    })
    if (choice === 1) event.preventDefault()
  })
})

function open() {
  const win = new BrowserWindow({
    width: 1366,
    height: 860,
    minWidth: 375,
    minHeight: 540,
    backgroundColor: '#f6faf1',
    title: 'Kanadeus',
    autoHideMenuBar: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
  })
  win.removeMenu()
  void win.loadURL(origin + '/')
}

if (!app.requestSingleInstanceLock()) {
  console.error('Kanadeus is already open with this library.')
  app.exit(75)
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows()
    if (win?.isMinimized()) win.restore()
    win?.focus()
  })
  app.on('window-all-closed', () => app.quit())
  void app.whenReady().then(() => {
    restrict(session.defaultSession)
    serve(session.defaultSession)
    open()
    console.log('Library: ' + root + '\nImport and export folder: ' + exchange)
  })
}
