// Start the package built for this system. Its library stays beside it, so
// npm start and the launcher in that package open the same projects.
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const system = process.platform === 'linux' ? 'linux' : 'windows'
const file = path.resolve(import.meta.dirname, '..', 'dist', system, 'start.mjs')
// The studio only starts when it is the file on the command line.
process.argv.splice(1, Infinity, file, '--open')
await import(pathToFileURL(file))
