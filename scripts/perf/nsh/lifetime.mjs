import { mkdirSync, mkdtempSync, realpathSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'

export function lifetime() {
  mkdirSync('/tmp/opencode', { recursive: true, mode: 0o700 })
  const base = realpathSync('/tmp/opencode')
  if (!['/tmp/opencode', '/private/tmp/opencode'].includes(base)) throw new Error('temporary directory')
  const root = mkdtempSync(join(base, 'nsh-perf-'))
  let profile
  try { profile = mkdtempSync(join(base, 'oc-profile-nsh-')) }
  catch (error) { rmSync(root, { recursive: true }); throw error }
  const directories = [root, profile].map(path => ({ path, created: statSync(path) }))
  const owned = []
  let closing
  let cleanup
  const shutdown = () => {
    if (!closing) closing = (async () => {
      let failed = false
      while (owned.length) {
        try { await owned.pop().close() } catch { failed = true }
      }
      if (failed) throw new Error('shutdown')
    })().finally(() => { closing = null })
    return closing
  }
  const finish = () => {
    cleanup ??= (async () => {
      try { await shutdown() } finally {
        for (const { path, created } of directories) {
          const current = statSync(path)
          if (realpathSync(path) !== path || current.dev !== created.dev || current.ino !== created.ino) throw new Error('ownership')
          rmSync(path, { recursive: true, force: true })
        }
      }
    })()
    return cleanup
  }
  return { root, profile, owned, shutdown, finish }
}
