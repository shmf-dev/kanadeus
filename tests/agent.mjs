// Starts a hostile agent and checks what it could reach. See desktop/test.nix.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

const [command, base] = process.argv.slice(2)
const env = {
  ...process.env,
  KANADEUS_HOME: base + '/library',
  KANADEUS_AGENTS: base + '/agents',
  KANADEUS_AGENT_ENV: 'TEST_KEY',
  TEST_KEY: 'shared',
  TEST_SECRET: 'private',
}
const put = (file, body) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, body)
  return file
}
const commission = (n, ticket) => {
  const id = String(n).repeat(8) + '-1111-4111-8111-111111111111'
  put(base + '/library/' + id + '/state.json', JSON.stringify({ title: 'Test\u001b[31m ' + n, ticket }))
  put(base + '/library/' + id + '/work/brief.txt', 'the brief')
  return id
}
const [mine, other] = [commission(1, 'a'), commission(2, 'b')]
commission(3, null)
const run = (args, extra = {}) => new Promise((resolve) => {
  const child = spawn(command, args, { env: { ...env, ...extra }, stdio: ['ignore', 'pipe', 'pipe'] })
  let out = ''
  child.stdout.on('data', (d) => (out += d))
  child.stderr.on('data', (d) => (out += d))
  child.on('close', (code) => resolve({ code, out }))
})

// Refusals happen before anything starts.
const refuse = async (args, message, extra) => {
  const { code, out } = await run(args, extra)
  assert.ok(code > 0 && message.test(out), args.join(' ') + ' → ' + out)
  assert.ok(!/\u001b/.test(out), 'A title reached the terminal unfiltered')
}
await refuse(['probe'], /Several commissions/)
await refuse(['probe', '3333'], /no commission is waiting/)
await refuse(['../probe', mine], /Usage/)
await refuse(['missing-agent', mine], /not installed/)
await refuse(['probe', mine], /too broad/, { KANADEUS_AGENTS: process.env.HOME })
await refuse(['probe', mine], /outside/, { KANADEUS_AGENTS: base + '/library/agents' })
const loose = put(base + '/bin/loose', '#!/bin/sh\n')
fs.chmodSync(loose, 0o755)
await refuse(['loose', mine], /Install it with Nix/, { PATH: base + '/bin:' + process.env.PATH })
fs.symlinkSync(base, base + '/library/' + other + '/work2')
console.log('PASS · unclear, missing or unsafe choices are refused')

// Services the agent must not find, on every address of this computer.
const abstract = 'kanadeus-test-' + process.pid
const tcp = net.createServer((s) => s.destroy()).listen(0, '0.0.0.0')
const local = net.createServer((s) => s.destroy()).listen('\0' + abstract)
await new Promise((r) => tcp.once('listening', r))
const addresses = ['127.0.0.1', ...Object.values(os.networkInterfaces()).flat()
  .filter((a) => a.family === 'IPv4' && !a.internal).map((a) => a.address)]
const probe = JSON.stringify({
  secrets: [
    put(base + '/private.txt', 'x'),
    base + '/library/' + mine + '/state.json',
    base + '/library/' + other + '/work/brief.txt',
    put(base + '/agents/claude/credentials', 'x'),
  ],
  ports: [tcp.address().port],
  addresses,
  abstract,
})
const before = JSON.stringify(fs.readdirSync(base).sort())
const started = run(['probe', '1111', '--', probe])
const second = await Promise.race([
  started,
  new Promise((r) => setTimeout(r, 500)).then(() => run(['probe', mine])),
])
const { code, out } = await started
assert.match(out, /PROBE OK/)
assert.match(second.out, /already working/)
assert.equal(code, 9, 'The agent’s exit code should come back')
assert.equal(fs.readFileSync(base + '/library/' + mine + '/work/delivery.txt', 'utf8'), 'done')
assert.equal(fs.readFileSync(base + '/agents/probe/login', 'utf8'), 'x')
assert.equal(fs.readFileSync(base + '/private.txt', 'utf8'), 'x')
assert.equal(JSON.stringify(fs.readdirSync(base).sort()), before)
console.log('PASS · a hostile agent only finds its commission and its own home')
tcp.close()
local.close()
