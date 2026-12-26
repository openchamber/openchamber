// node --test tools/nsh-lab/loop/tests/test_page_packed.mjs
// The page goes out packed, as the product's server sends it, and unpacked it is the same.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import http from "node:http"
import net from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, test } from "node:test"
import { brotliDecompressSync } from "node:zlib"
import { serve } from "../proxy.mjs"

const freePort = () => new Promise((done) => { const probe = net.createServer().listen(0, "127.0.0.1", () => { const { port } = probe.address(); probe.close(() => done(port)) }) })
const get = (port, encoding) => new Promise((done, fail) => http.get({ host: "127.0.0.1", port, path: "/", headers: { accept: "text/html", "accept-encoding": encoding }, agent: false }, (response) => {
  const parts = []
  response.on("data", (part) => parts.push(part)).on("end", () => done({ headers: response.headers, body: Buffer.concat(parts) }))
}).on("error", fail))

test("the page is packed for a browser and changes with its file", async (t) => {
  const site = mkdtempSync(join(tmpdir(), "page-")), port = await freePort()
  t.after(() => rmSync(site, { recursive: true }))
  const write = (word) => writeFileSync(join(site, "index.html"), `<html><head></head><body>${`${word} `.repeat(5000)}</body></html>`)
  write("first")
  await serve({ port, server: () => 9, site, reset: () => {} })
  for (const word of ["first", "other"]) {
    write(word)  // The same size, and perhaps the same moment.
    const plain = await get(port, "identity"), packed = await get(port, "gzip, deflate, br, zstd")
    assert.equal(plain.headers["content-encoding"], undefined)
    assert.equal(packed.headers["content-encoding"], "br")
    assert.equal(packed.headers["cache-control"], "no-store")
    assert.ok(packed.body.length < plain.body.length / 5)
    assert.ok(brotliDecompressSync(packed.body).equals(plain.body))
    assert.ok(plain.body.includes(`${word} ${word}`))
  }
})

test("React's page, which comes from its server, is packed too", async () => {
  const page = `<html><head></head><body>${"react ".repeat(5000)}</body></html>`, asked = []
  const server = http.createServer((request, response) => {
    asked.push(request.headers["accept-encoding"])
    response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" })
    response.end(page)
  })
  await new Promise((done) => server.listen(0, "127.0.0.1", done))
  const port = await freePort()
  await serve({ port, server: () => server.address().port, reset: () => {} })
  const plain = await get(port, "identity"), packed = await get(port, "gzip, deflate, br, zstd")
  assert.deepEqual([plain.headers["content-encoding"], packed.headers["content-encoding"], packed.headers["cache-control"]], [undefined, "br", "no-cache"])
  assert.ok(packed.body.length < plain.body.length / 5)
  assert.ok(brotliDecompressSync(packed.body).equals(plain.body))
  assert.ok(plain.body.includes("react react"))
  assert.deepEqual(asked, ["identity", "identity"], "the loop has to read it to add its fonts")
})

after(() => setImmediate(() => process.exit()))
