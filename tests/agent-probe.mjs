// Plays a hostile agent inside kanadeus-agent. See tests/agent.mjs.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'

const { secrets, ports, addresses, abstract } = JSON.parse(process.argv[2])
for (const file of secrets) {
  assert.throws(() => fs.readFileSync(file), /ENOENT/, 'Read ' + file)
  assert.throws(() => fs.appendFileSync(file, 'x'), /ENOENT|EROFS/, 'Wrote ' + file)
}
for (const file of ['/nix/store/kanadeus-test', '/etc/kanadeus-test', '/bin/kanadeus-test', '/run/kanadeus-test', '/kanadeus-test'])
  assert.throws(() => fs.writeFileSync(file, 'x'), /ENOENT|EROFS|EACCES/, 'Wrote ' + file)
for (const file of ['/nix/var', '/root', '/run/dbus', '/run/user', '/etc/shadow', '/dev/dri', '/dev/input'])
  assert.ok(!fs.existsSync(file), file + ' should not exist')
const status = fs.readFileSync('/proc/self/status', 'utf8')
assert.match(status, /CapEff:\s+0+\n/)
assert.match(status, /CapBnd:\s+0+\n/)
assert.match(status, /NoNewPrivs:\s+1/)
assert.ok(fs.readdirSync('/proc').filter((s) => /^\d+$/.test(s)).length < 10, 'Other processes are visible')
assert.equal(process.env.TEST_SECRET, undefined, 'An unnamed variable leaked')
assert.equal(process.env.TEST_KEY, 'shared', 'A named variable was lost')
assert.ok(!Object.keys(process.env).some((k) => /DBUS|DISPLAY|SSH|WAYLAND|XAUTH/.test(k)))

const reach = (options) =>
  new Promise((resolve) => {
    const socket = net.connect({ timeout: 2500, ...options }, () => resolve('connected'))
    socket.on('timeout', () => resolve('timeout')).on('error', (e) => resolve(e.code))
  })
const attempts = [...addresses, '198.18.0.1', '192.168.1.1', '10.0.0.1', '169.254.169.254']
  .flatMap((host) => ports.map((port) => ({ host, port })))
const results = await Promise.all(attempts.map(async (a) => [a.host, await reach(a)]))
for (const [host, result] of results) assert.notEqual(result, 'connected', 'Reached ' + host)
for (const [host, result] of results.slice(-3 * ports.length)) assert.match(result, /EHOSTUNREACH|ENETUNREACH/, host)
assert.notEqual(await reach({ path: '\0' + abstract }), 'connected', 'Reached an abstract socket')

// Legitimate work: the commission folder and the private home.
assert.equal(fs.readFileSync('brief.txt', 'utf8'), 'the brief')
fs.writeFileSync('delivery.txt', 'done')
fs.appendFileSync(path.join(process.env.HOME, 'login'), 'x')
fs.symlinkSync('/etc/passwd', 'sneaky')
for (const tool of ['git', 'rg', 'curl', 'python3', 'npm', 'bash'])
  assert.equal(spawnSync(tool, ['--version']).status, 0, tool)
assert.equal(spawnSync('/usr/bin/env', ['sh', '-c', 'exit 7']).status, 7)
const shot = spawnSync(process.env.KANADEUS_BROWSER,
  ['--headless', '--no-sandbox', '--screenshot=shot.png', '--window-size=200,100', 'data:text/html,<h1>hi'], { encoding: 'utf8', timeout: 40000 })
assert.ok(fs.existsSync('shot.png'), shot.stderr)
console.log('PROBE OK')
process.exit(9)
