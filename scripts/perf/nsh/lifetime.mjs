import { mkdtempSync, realpathSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export function lifetime() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'nsh-perf-')))
  const created = statSync(root)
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
        const current = statSync(root)
        if (realpathSync(root) !== root || current.dev !== created.dev || current.ino !== created.ino) throw new Error('ownership')
        rmSync(root, { recursive: true, force: true })
      }
    })()
    return cleanup
  }
  return { root, owned, shutdown, finish }
}
