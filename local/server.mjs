import http from 'node:http'
import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { library, check } from './store.mjs'
import { started } from '../kit/tools/entry.mjs'

// The build embeds the same allowlisted tools as the offline ZIP.
const base = path.dirname(await fs.realpath(fileURLToPath(import.meta.url)))
const host = '127.0.0.1'
const defaultPort = 4317
// Only reuse a listener for this installation and this library. Do not send
// local paths, project information or the studio's API key in the probe.
const instance = root => createHash('sha256').update(JSON.stringify([base, path.resolve(root)])).digest('hex')
const limit = 220 * 1024 * 1024
async function body(req) {
  check(req.headers['content-type'] === 'application/json', 'JSON required.', 415)
  check(
    Number(req.headers['content-length'] || 0) <= limit,
    'Project too large for a single transfer.',
    413
  )
  let count = 0
  const parts = []
  for await (const chunk of req) {
    count += chunk.length
    check(count <= limit, 'Project too large for a single transfer.', 413)
    parts.push(chunk)
  }
  const data = JSON.parse(Buffer.concat(parts).toString('utf8'))
  check(data && typeof data === 'object', 'Invalid request.')
  return data
}
export async function serve(agentTools, { root = path.join(base, 'library'), port = defaultPort } = {}) {
  await fs.mkdir(root, { recursive: true })
  const dispatch = library(root, agentTools)
  const key = randomBytes(32).toString('hex')
  const template = await fs.readFile(path.join(base, 'Studio.html'), 'utf8')
  if (!template.includes('<head>') || !template.includes('connect-src data:'))
    throw Error('Extract Studio.html and start.mjs from the same release.')
  const html = template
    .replace('<head>', '<head><meta name="kanadeus-local" content="' + key + '">')
    .replace('connect-src data:', "connect-src 'self' data:")
  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    try {
      const addr = host + ':' + server.address().port
      check(
        req.headers.host === addr && (!req.headers.origin || req.headers.origin === 'http://' + addr),
        'Local requests only.',
        403
      )
      if (req.method === 'HEAD' && req.url === '/studio') {
        res.writeHead(204, { 'X-Kanadeus-Instance': instance(root) }).end()
        return
      }
      if (req.method === 'GET' && req.url === '/') {
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        res.end(html)
        return
      }
      if (req.url === '/favicon.ico') {
        res.writeHead(204).end()
        return
      }
      check(req.method === 'POST' && /^\/api\/[a-z]+$/.test(req.url), 'Not found.', 404)
      check(
        req.headers.origin === 'http://' + addr && req.headers['x-kanadeus'] === key,
        'Refresh the studio after restarting the server.',
        403
      )
      const result = await dispatch(req.url.slice(5), await body(req))
      res.end(JSON.stringify(result))
    } catch (e) {
      res.statusCode = e.status || 400
      const error = e.status
        ? e.message
        : e.code === 'ENOENT'
          ? 'Missing project file. Check the evidence paths.'
          : e instanceof SyntaxError
            ? 'Unreadable JSON. Check the submitted files.'
            : 'Could not access this project. Check the local studio window.'
      if (!e.status) console.warn(e.message)
      res.end(JSON.stringify({ error }))
    }
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, resolve)
  })
  return { server, url: 'http://' + host + ':' + server.address().port + '/' }
}
export function configuredPort(setting) {
  if (setting == null || setting === '') return defaultPort
  const port = Number(setting)
  return /^[0-9]+$/.test(setting) && port <= 65535 ? port : null
}
export async function start(serve) {
  if (!started(import.meta.url)) return
  const port = configuredPort(process.env.KANADEUS_PORT)
  if (port === null) {
    console.error('Invalid KANADEUS_PORT. Use a number from 0 to 65535 without quotes or spaces.')
    process.exitCode = 1
    return
  }
  const root = path.resolve(process.env.KANADEUS_HOME || path.join(base, 'library'))
  let url
  try {
    const desk = await serve({ port, root })
    url = desk.url
    console.log('Kanadeus is ready at ' + url + '\nKeep this window open while you work. Press Ctrl+C to stop.')
  } catch (error) {
    if (error.code === 'EACCES' && error.syscall === 'listen') {
      console.error('Cannot listen on port ' + port + '. Set KANADEUS_PORT to an available port and try again.')
      process.exitCode = 1
      return
    }
    if (error.code !== 'EADDRINUSE') throw error
    url = 'http://' + host + ':' + port + '/'
    const probe = await fetch(url + 'studio', {
      method: 'HEAD', redirect: 'error', signal: AbortSignal.timeout(1500),
    }).catch(() => null)
    if (probe?.status !== 204 || probe.headers.get('x-kanadeus-instance') !== instance(root)) {
      console.error('Port ' + port + ' is in use. Check the first studio window or set KANADEUS_PORT to a free port.')
      process.exitCode = 1
      return
    }
    console.log('Kanadeus is already running at ' + url + '\nKeep the original launcher window open.')
  }
  const linux = process.platform === 'linux'
  const opener = linux ? 'xdg-open' : process.platform === 'win32' && 'explorer.exe'
  if (opener && process.argv.includes('--open') && process.env.KANADEUS_NO_OPEN !== '1') {
    const help = () => console.log('Open the address above in your browser.')
    // xdg-open can become the browser. Its own session keeps Ctrl+C here from closing it.
    const browser = spawn(opener, [url], { stdio: 'ignore', windowsHide: true, detached: linux })
    browser.on('error', help)
    if (linux) browser.on('exit', code => { if (code) help() }).unref()
  }
}
