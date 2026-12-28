import { angleFile } from '../kit/src/commission.js'
// ZIP (STORE). Guide names use validated asset IDs, never client filenames.
// The PNG is already compressed. Keep the files readable even on an offline machine.
const utf8 = new TextEncoder()
const crcTable = Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0)
  return n
})
function crc(bytes) {
  let sum = 0xffffffff
  for (const byte of bytes) sum = crcTable[(sum ^ byte) & 255] ^ (sum >>> 8)
  return (sum ^ 0xffffffff) >>> 0
}
const word = (x) => [x & 255, (x >>> 8) & 255]
const dword = (x) => [...word(x), ...word(x >>> 16)]
export function briefZip(image, settings, brief, starter, notes = [], sheet, update = '') {
  const files = [
    [
      'reference.png',
      Uint8Array.from(atob(image.slice(image.indexOf(',') + 1)), (c) => c.charCodeAt(0)),
    ],
    ['commission.json', utf8.encode(settings)],
    ['brief.txt', utf8.encode(brief)],
  ]
  if (sheet)
    files.push([
      angleFile(sheet),
      Uint8Array.from(atob(sheet.data.split(',')[1]), (c) => c.charCodeAt(0)),
    ])
  if (starter)
    for (const [name, source] of Object.entries(starter)) files.push([name, utf8.encode(source)])
  files.push(...pinFiles(notes))
  return zipFiles(update ? files.map(([file, data]) => [update + '/' + file, data]) : files)
}
function pinFiles(notes) {
  return notes.filter(n => n.preview).map(n => [
    'feedback/pin-' + Number(n.number) + '.png',
    Uint8Array.from(atob(n.preview.split(',')[1]), c => c.charCodeAt(0)),
  ])
}
export function notesZip(text, notes) {
  return zipFiles([['Notes.txt', utf8.encode(text)], ...pinFiles(notes)])
}
// A third value on a file is its Unix mode. Linux needs it to run a launcher.
export function zipFiles(files, now = new Date()) {
  const records = [],
    directory = []
  let offset = 0,
    total = 0
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()
  for (const [name, bytes, mode] of files) {
    const fname = utf8.encode(name)
    const entry = [
      ...word(20),
      ...word(0x800),
      0,
      0,
      ...word(time),
      ...word(date),
      ...dword(crc(bytes)),
      ...dword(bytes.length),
      ...dword(bytes.length),
      ...word(fname.length),
      0,
      0,
    ]
    const local = Uint8Array.from([80, 75, 3, 4, ...entry, ...fname])
    const header = Uint8Array.from([
      80,
      75,
      1,
      2,
      20,
      mode ? 3 : 0,
      ...entry,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      ...word(mode || 0),
      ...dword(offset),
      ...fname,
    ])
    records.push(local, bytes)
    directory.push(header)
    offset += local.length + bytes.length
    total += header.length
  }
  const end = Uint8Array.from([
    80,
    75,
    5,
    6,
    0,
    0,
    0,
    0,
    ...word(files.length),
    ...word(files.length),
    ...dword(total),
    ...dword(offset),
    0,
    0,
  ])
  return new Blob([...records, ...directory, end], { type: 'application/zip' })
}
