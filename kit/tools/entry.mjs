import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

// Compare real files even when Node preserves the main module's symlink.
export function started(url) {
  const file = process.argv[1]
  if (!file) return false
  try {
    return fs.realpathSync(file) === fs.realpathSync(fileURLToPath(url))
  } catch (error) {
    // A wrapper can be a pipe or a temporary script that has already gone.
    if (['ENOENT', 'ENOTDIR', 'ELOOP', 'EINVAL'].includes(error.code)) return false
    throw error
  }
}
