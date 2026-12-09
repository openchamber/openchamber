/**
 * The machine's reference stand: the React app of this checkout on the
 * fixture model, one shared headless Chrome, a pool of namespaces, and a
 * control socket the `ref.mjs` commands talk to. One per machine: the pid
 * file in the reference home is taken exclusively.
 */

import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync, writeSync } from "node:fs"
import { createServer } from "node:http"
import { join } from "node:path"
import process from "node:process"

import { startBrowser } from "../verify/browser.mjs"
import { enterNamespace } from "../verify/namespace.mjs"
import { WARMUP } from "../verify/run.mjs"
import { acquireSlot } from "../verify/slots.mjs"
import { DEFAULT_MODEL, prepareStandTools } from "../verify/stand.mjs"
import { runStep } from "../verify/steps.mjs"
import { capture, captureUnit } from "./capture.mjs"
import { cropCapture } from "./crop.mjs"
import { createPool } from "./pool.mjs"
import { paths, runningPid } from "./home.mjs"
import { REPO_ROOT, buildKey, captureDir, reactRevision, standRevision, unitRevision } from "./key.mjs"
import { processTreeMemory } from "./memory.mjs"

/** Takes the pid file, or throws when a live daemon holds it. A dead holder's file is taken over. */
const takePidFile = () => {
  const { pid } = paths()
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = openSync(pid, "wx", 0o600)
      writeSync(fd, String(process.pid))
      closeSync(fd)
      return
    } catch (error) {
      if (error.code !== "EEXIST") throw error
      const holder = runningPid()
      if (holder) throw new Error(`A reference stand already runs (pid ${holder})`)
      rmSync(pid, { force: true })
    }
  }
  throw new Error("Could not take the reference stand's pid file")
}

const writeState = (state) => {
  const file = paths().state
  writeFileSync(`${file}.tmp`, JSON.stringify(state, null, 1), { mode: 0o600 })
  renameSync(`${file}.tmp`, file)
}

const readBody = (incoming) => new Promise((resolveBody, reject) => {
  const chunks = []
  incoming.on("data", (chunk) => chunks.push(chunk))
  incoming.on("end", () => {
    try { resolveBody(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}) } catch (error) { reject(error) }
  })
  incoming.on("error", reject)
})

export const serve = async ({ max, idleMinutes, chrome }) => {
  // A ticket the queue's wrapper claimed would be held for the daemon's whole life; the stand takes its own, briefly.
  delete process.env.OPENCHAMBER_HEAVY_RUN_TICKET
  const files = paths()
  mkdirSync(files.home, { recursive: true, mode: 0o700 })
  await prepareStandTools()
  const handedOver = await enterNamespace()
  if (handedOver !== null) return handedOver
  takePidFile()
  const log = (message) => console.log(`[reference ${new Date().toISOString().slice(11, 19)}] ${message}`)
  const startedAt = Date.now()
  const state = { pid: process.pid, checkout: REPO_ROOT, socket: files.socket, state: "queued", startedAt: new Date(startedAt).toISOString(), max }
  const vocabulary = JSON.parse(readFileSync(join(REPO_ROOT, "scripts/verify/vocabulary.json"), "utf8"))
  const standRev = standRevision()
  let pool = null
  let browser = null
  let releaseSlot = () => undefined
  // A heavy-run slot only for the stand's heavy moments: the cold start with
  // Vite's warm-up, and starting a namespace. A warm stand reading holds none,
  // so it never keeps the machine's queue waiting while it idles.
  const heavy = async (label, run) => {
    const release = await acquireSlot({ log, label })
    try { return await run() } finally { release() }
  }
  let control = null
  const inflight = new Map()
  let stopping = null
  // Unit fixture pages, one Vite per checkout that asks (a writer's worktree reads its own fixtures).
  const fixtureServers = new Map()
  const fixtureServer = (checkout) => {
    let entry = fixtureServers.get(checkout)
    if (!entry) {
      const configFile = join(checkout, "packages/nsh/reference/react/vite.config.mjs")
      if (!existsSync(configFile)) throw new Error(`${checkout} has no unit fixture page (packages/nsh/reference/react)`)
      entry = { used: Date.now(), starting: (async () => {
        const { createServer: createVite } = await import("vite")
        const server = await createVite({ configFile, logLevel: "warn", server: { host: "127.0.0.1", strictPort: false } })
        await server.listen()
        log(`fixture page of ${checkout} at ${server.resolvedUrls.local[0]}`)
        return server
      })() }
      entry.starting.catch(() => fixtureServers.delete(checkout))
      fixtureServers.set(checkout, entry)
    }
    entry.used = Date.now()
    return entry.starting
  }
  const fixtureSweep = setInterval(() => {
    for (const [checkout, entry] of fixtureServers) {
      if (Date.now() - entry.used < idleMinutes * 60_000) continue
      fixtureServers.delete(checkout)
      void entry.starting.then((server) => server.close()).catch(() => undefined)
    }
  }, 30_000)
  fixtureSweep.unref()

  const stopAll = () => {
    stopping ??= (async () => {
      state.state = "stopping"
      writeState(state)
      log("stopping")
      try {
        clearInterval(fixtureSweep)
        for (const entry of fixtureServers.values()) await entry.starting.then((server) => server.close()).catch(() => undefined)
        await browser?.stop().catch((error) => log(`Chrome did not stop cleanly: ${error.message}`))
        await pool?.close().catch((error) => log(`a namespace did not stop cleanly: ${error.message}`))
      } finally {
        releaseSlot()
        await new Promise((done) => (control ? control.close(() => done()) : done()))
        if (process.platform !== "win32") rmSync(files.socket, { force: true })
        rmSync(files.state, { force: true })
        rmSync(files.pid, { force: true })
        log("stopped")
      }
    })()
    return stopping
  }
  for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143]]) {
    process.on(signal, () => { void stopAll().finally(() => process.exit(code)) })
  }

  const describe = () => ({ ...state, uptimeSeconds: Math.round((Date.now() - startedAt) / 1000), pool: pool?.describe() ?? null, reading: [...inflight.keys()], memory: processTreeMemory(process.pid) })

  /** A read in flight is shared by every caller of the same key. */
  const once = (id, run) => {
    let pending = inflight.get(id)
    if (!pending) {
      pending = run().finally(() => inflight.delete(id))
      inflight.set(id, pending)
    }
    return pending
  }

  const result = (dir, meta, cached, request) => {
    const files = { cached, dir, shot: join(dir, "shot.png"), tree: join(dir, "tree.json"), owners: join(dir, "owners.json"), meta: join(dir, "meta.json"), settled: meta.settled, timings: meta.timings }
    if (meta.unit) files.unitLayout = join(dir, "unit-layout.json")
    if (!request.crop) return files
    return { ...files, crop: cropCapture(dir, request.crop, request.index ?? 0) }
  }

  // A unit's fixture page needs no namespace: it reads no server.
  const readUnit = async (request, key) => {
    const checkout = request.checkout ?? REPO_ROOT
    const revision = unitRevision(checkout)
    const dir = captureDir(revision.rev, key)
    if (existsSync(join(dir, "meta.json"))) return result(dir, JSON.parse(readFileSync(join(dir, "meta.json"), "utf8")), true, request)
    const meta = await once(`${revision.rev}/${key.slug}-${key.hash}`, async () => {
      const server = await fixtureServer(checkout)
      log(`reading unit ${key.unit} ${key.theme} of ${checkout}`)
      return captureUnit({ key, revision, revisionNow: () => unitRevision(checkout), browser, fixtureUrl: server.resolvedUrls.local[0], dir })
    })
    return result(dir, meta, false, request)
  }

  const read = async (request) => {
    if (state.state !== "ready") throw new Error(`The reference stand is ${state.state}`)
    if (standRevision() !== standRev) throw new Error("The server or the reference tool changed since the reference stand started, and it runs the code it started with. Restart it: ref.mjs down && ref.mjs up")
    const key = buildKey(request)
    if (key.unit) return readUnit(request, key)
    // One stand per machine draws one checkout's app; a caller in another checkout would get that one's.
    if (request.checkout && request.checkout !== REPO_ROOT) throw new Error(`The reference stand runs the app of ${REPO_ROOT}, not of ${request.checkout}. Read from that checkout, or restart the stand from yours: ref.mjs down && ref.mjs up`)
    const revision = reactRevision()
    const dir = captureDir(revision.rev, key)
    if (existsSync(join(dir, "meta.json"))) return result(dir, JSON.parse(readFileSync(join(dir, "meta.json"), "utf8")), true, request)
    const meta = await once(`${revision.rev}/${key.slug}-${key.hash}`, async () => {
      const namespace = await pool.acquire()
      try {
        log(`reading ${key.target}${key.state ? `.${key.state}` : ""} ${key.theme} ${key.lang} ${key.width}x${key.height} in ns${namespace.index}`)
        return await capture({ key, revision, namespace, browser, vocabulary, dir })
      } finally {
        pool.release(namespace)
      }
    })
    return result(dir, meta, false, request)
  }

  control = createServer(async (incoming, outgoing) => {
    const answer = (status, body) => {
      outgoing.writeHead(status, { "content-type": "application/json" })
      outgoing.end(JSON.stringify(body))
    }
    try {
      if (incoming.method === "GET" && incoming.url === "/status") return answer(200, describe())
      if (incoming.method === "POST" && incoming.url === "/read") return answer(200, await read(await readBody(incoming)))
      if (incoming.method === "POST" && incoming.url === "/shutdown") {
        answer(200, { stopping: true })
        void stopAll().finally(() => process.exit(0))
        return
      }
      answer(404, { error: `No ${incoming.method} ${incoming.url}` })
    } catch (error) {
      answer(500, { error: error.message })
    }
  })
  // Reads can take minutes when they wait for a namespace.
  control.requestTimeout = 0
  control.headersTimeout = 60_000
  if (process.platform !== "win32") rmSync(files.socket, { force: true })
  await new Promise((done, reject) => control.once("error", reject).listen(files.socket, () => done()))
  writeState(state)

  try {
    releaseSlot = await acquireSlot({ log, label: "Reference stand" })
    state.state = "starting"
    writeState(state)
    pool = createPool({ max, idleMs: idleMinutes * 60_000, logsDir: files.logs, log, heavy })
    const first = await pool.startFirst()
    browser = await startBrowser({ chrome, onSpawn: first.stand.trackProcess })
    // Vite compiles the chat, Changes and Files on first load; nobody's first read should wait for it.
    const page = await browser.newPage()
    try {
      const ctx = { page, stand: first.stand, vocabulary, vars: { project: first.stand.project }, background: [], defaultModel: DEFAULT_MODEL }
      for (const step of WARMUP) await runStep(step, ctx)
    } finally {
      await page.dispose()
      pool.release(first)
    }
    releaseSlot()
    releaseSlot = () => undefined
    Object.assign(state, { state: "ready", readyAt: new Date().toISOString(), readySeconds: Math.round((Date.now() - startedAt) / 1000), uiUrl: first.stand.uiUrl })
    writeState(state)
    log(`ready after ${state.readySeconds}s; ns1 at ${first.stand.uiUrl}`)
  } catch (error) {
    log(`failed to start: ${error.message}`)
    await stopAll()
    return 2
  }
  await new Promise(() => undefined)
  return 0
}
