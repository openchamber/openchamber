import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { existsSync, mkdtempSync, readFileSync, rmSync, watch, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import process from "node:process"
import test from "node:test"
import { fileURLToPath } from "node:url"

test("Vite reports its fallback listener instead of accepting the occupied port's HTTP 200", { timeout: 30_000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), "verify-vite-bind-"))
  const occupied = createServer((_req, res) => res.end("foreign server"))
  const ready = join(root, "vite-port")
  let child
  let exited
  let watcher
  try {
    occupied.listen(0, "127.0.0.1")
    await once(occupied, "listening")
    const preferred = occupied.address().port
    const foreign = await fetch(`http://127.0.0.1:${preferred}/`)
    assert.equal(foreign.status, 200)
    assert.equal(await foreign.text(), "foreign server")
    writeFileSync(join(root, "index.html"), "<html><body>owned Vite fixture</body></html>")
    const readyEvent = new Promise((resolve, reject) => {
      watcher = watch(root, () => { if (existsSync(ready)) resolve() })
      watcher.once("error", reject)
    })
    child = spawn(process.execPath, [fileURLToPath(new URL("./vite-stand.mjs", import.meta.url)), String(preferred), ready], {
      cwd: root, stdio: "inherit",
    })
    exited = once(child, "exit")
    await Promise.race([readyEvent, exited.then(([code]) => { throw new Error(`Vite exited before binding: ${code}`) }),
      once(AbortSignal.timeout(20_000), "abort").then(() => { throw new Error("Vite did not report a port") })])
    const bound = Number(readFileSync(ready, "utf8"))
    assert.notEqual(bound, preferred)
    assert.match(await (await fetch(`http://127.0.0.1:${bound}/`)).text(), /owned Vite fixture/)
    assert.match(await (await fetch(`http://127.0.0.1:${bound}/@vite/client`)).text(), /createHotContext/)
  } finally {
    watcher?.close()
    child?.kill()
    await exited
    occupied.close()
    rmSync(root, { recursive: true, force: true })
  }
})
