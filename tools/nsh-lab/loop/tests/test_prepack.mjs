// node --test tools/nsh-lab/loop/tests/test_prepack.mjs
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import http from "node:http"
import net from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, test } from "node:test"
import { fileURLToPath } from "node:url"
import { brotliDecompressSync } from "node:zlib"
import { serve } from "../proxy.mjs"

const freePort = () => new Promise((done) => { const probe = net.createServer().listen(0, "127.0.0.1", () => { const { port } = probe.address(); probe.close(() => done(port)) }) })
const get = (port, path) => new Promise((done, fail) => http.get({ host: "127.0.0.1", port, path, headers: { "accept-encoding": "br" }, agent: false }, (response) => {
  const parts = []
  response.on("data", (part) => parts.push(part)).on("end", () => done({ headers: response.headers, body: Buffer.concat(parts) }))
}).on("error", fail))

test("a timing run sends the files as they were packed before it, and packs only what is new", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "prepack-")), site = join(root, "site"), cache = join(root, "cache")
  t.after(() => rmSync(root, { recursive: true }))
  mkdirSync(join(site, "assets"), { recursive: true })
  const code = Array.from({ length: 3000 }, (_, index) => `export const value${index} = ${index * 7919 % 1000};`).join("\n")
  writeFileSync(join(site, "app.js"), code)
  writeFileSync(join(site, "assets/same.js"), code)
  writeFileSync(join(site, "small.js"), "1")
  writeFileSync(join(site, "picture.png"), "p".repeat(5000))
  const run = () => String(execFileSync("node", [fileURLToPath(new URL("../prepack.mjs", import.meta.url)), cache, site]))
  assert.match(run(), /Packed 1 files of NSH anew/)
  assert.equal(run(), "")
  const [name] = readdirSync(cache)
  assert.equal(readdirSync(cache).length, 1)
  const [ready, usual] = [await freePort(), await freePort()]
  await serve({ port: ready, server: () => 9, site, reset: () => {}, prepacked: cache })
  await serve({ port: usual, server: () => 9, site, reset: () => {} })
  const best = await get(ready, "/app.js")
  assert.ok(best.body.equals(readFileSync(join(cache, name))))
  assert.equal(best.headers["content-encoding"], "br")
  assert.equal(String(brotliDecompressSync(best.body)), code)
  // An edit after it goes out too, only packed less.
  writeFileSync(join(site, "app.js"), `${code}\nedited`)
  assert.match(String(brotliDecompressSync((await get(ready, "/app.js")).body)), /edited$/)
  writeFileSync(join(cache, "old.br"), "old")
  utimesSync(join(cache, "old.br"), 1, 1)
  run()
  assert.ok(!readdirSync(cache).includes("old.br"))
})

after(() => setImmediate(() => process.exit()))
