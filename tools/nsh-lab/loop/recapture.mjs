// Draws React fixtures of this checkout and records them as `units/UNIT/react.SCHEME.layout.json` does.
//   node recapture.mjs OUT [--allow-page-errors] UNIT...
// The page and its reader are the reference stand's (scripts/reference). Vite serves the fixtures from source,
// so nothing is built and only the units asked for are compiled.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join, resolve } from "node:path"
import process from "node:process"
import { registry } from "./registrations.mjs"

const [out, ...rest] = process.argv.slice(2)
const allowed = rest.includes("--allow-page-errors"), units = rest.filter((unit) => unit !== "--allow-page-errors")
const REPO = resolve(process.env.LOOP_REPO)
const { createServer } = await import(join(REPO, "node_modules/vite/dist/node/index.js"))
const { startBrowser } = await import(join(REPO, "scripts/verify/browser.mjs"))
const { captureUnit } = await import(join(REPO, "scripts/reference/capture.mjs"))
const { buildKey } = await import(join(REPO, "scripts/reference/key.mjs"))

const NSH = join(REPO, "packages/nsh"), FIXTURES = join(NSH, "reference/react/fixtures")
const INDEX = join(FIXTURES, "index.ts")

// No server stands behind the fixtures, so a store that asks for one gets the page itself. Every such unit says this.
const NO_SERVER = "the runtime returned a web page instead of an API response"
const SERVER = /^\/(api|auth|health)(\/|$)|^\/favicon\.ico$/

const registries = new Map(), unregistered = new Map()
for (const unit of units) {
  try { registries.set(unit, registry(NSH, unit)) } catch (error) { unregistered.set(unit, error) }
}
const PART = /__loop_([a-z0-9-]+)\.ts$/
const registrations = {
  name: "loop-registrations",
  enforce: "pre",
  // Nobody edits the checkout during a run, and watching it takes 25,000 of the 124,000 file watches the whole server
  // has. Vite skips a null while it merges settings, so it is set after that. The page still reloads itself when Vite
  // prepares a dependency late.
  configResolved: (config) => { config.server.watch = null },
  resolveId: (id) => (PART.test(id) ? join(FIXTURES, basename(id)) : undefined),
  load: (id) => {
    if (PART.test(id)) return registries.get(PART.exec(id)[1])
    if (id !== INDEX) return undefined
    const parts = [...registries.keys()].map((unit) => `  "${unit}": () => import("./__loop_${unit}.ts"),`).join("\n")
    return `const parts = {\n${parts}\n};\nexport const fixtures = (await parts[new URLSearchParams(location.search).get("unit")]()).fixtures;`
  },
}

mkdirSync(out, { recursive: true })
// A sealed tip does not always hold the folder TMPDIR names.
mkdirSync(tmpdir(), { recursive: true })
const server = await createServer({
  configFile: join(REPO, "packages/nsh/reference/react/vite.config.mjs"),
  // Beside the output, so a run neither finds nor leaves prepared dependencies in the checkout. Babel skips only node_modules.
  cacheDir: join(out, "node_modules/.vite"),
  logLevel: "warn",
  plugins: [registrations],
  server: { host: "127.0.0.1", strictPort: false },
})
let browser
const stop = async () => {
  await browser?.stop()
  await server.close()
}
for (const name of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(name, () => { void stop().finally(() => process.exit(130)) })

// The caller holds the checkout still. The stand's own revision needs a Git checkout, which this is not.
const revision = { rev: "loop", head: null, dirty: false }
const read = async (unit, theme) => {
  const key = buildKey({ target: `unit:${unit}`, theme })
  for (let attempt = 1; ; attempt += 1) {
    const dir = join(out, "reads", `${unit}.${theme}.${attempt}`)
    try {
      const meta = await captureUnit({ key, revision, revisionNow: () => revision, browser, fixtureUrl: server.resolvedUrls.local[0], dir })
      return { dir, meta }
    } catch (error) {
      // Vite reloads the page when it meets a dependency it has not prepared yet, and whatever was asked of it is lost.
      if (attempt === 4 || !/changed during the read|0 nodes match|Execution context|find context|navigated|no reply/.test(error.message)) throw error
      console.log(`  again: ${error.message.slice(0, 120)}`)
    }
  }
}

/** Some fixtures show the page's own address. A reader beside another one gets the next port, so all of them say the first.
 * The digits are equally wide. */
const usualPort = (layout) => layout.replace(new RegExp(`(127\\.0\\.0\\.1|localhost):${new URL(server.resolvedUrls.local[0]).port}(?!\\d)`, "g"), "$1:5173")

/** What the page itself says when a fixture shows nothing. */
const complaints = async (unit) => {
  const page = await browser.newPage()
  try {
    await page.navigate(`${server.resolvedUrls.local[0]}?unit=${unit}&scheme=dark`)
    await page.poll(`!!document.querySelector("#fixture [data-testid]")`, 10_000)
    return page.consoleErrors.map((error) => `\n    ${error.slice(0, 400)}`).join("")
  } finally {
    await page.dispose()
  }
}

const unread = []
let opened
try {
  await server.listen()
  browser = await startBrowser({ chrome: process.env.CHROME_BINARY })
  // The reader's meta keeps five errors, and requests to a server can be all five.
  const newPage = browser.newPage.bind(browser)
  browser.newPage = async (...how) => {
    const page = opened = await newPage(...how)
    page.client.on("Network.responseReceived", ({ response }) => {
      const { pathname } = new URL(response.url)
      if (response.status >= 400 && !SERVER.test(pathname)) page.consoleErrors.push(`${response.status} ${response.url}`)
    })
    return page
  }
  for (const unit of units) {
    try {
      if (unregistered.has(unit)) throw unregistered.get(unit)
      for (const theme of ["dark", "light"]) {
        const { dir, meta } = await read(unit, theme)
        const errors = [...new Set(opened.consoleErrors)].filter((error) => !error.includes(NO_SERVER)).map((error) => `\n    ${error.slice(0, 400)}`).join("")
        // A fixture can draw and still have thrown in an effect, which leaves half of what it should show.
        if (errors && !allowed) throw new Error(`${theme} drew ${meta.unitNodes} elements, but the page reported errors. --allow-page-errors stores it all the same.${errors}`)
        if (errors) console.log(`errors on the page of ${unit} ${theme}, allowed:${errors}`)
        writeFileSync(join(out, `${unit}.${theme}.json`), usualPort(readFileSync(join(dir, "unit-layout.json"), "utf8")))
        copyFileSync(join(dir, "shot.png"), join(out, `${unit}.${theme}.png`))
        console.log(`read  ${unit} ${theme}: ${meta.unitNodes} elements in ${(meta.timings.total / 1000).toFixed(1)}s${meta.settled ? "" : ", still loading or moving after 15 s"}`)
      }
    } catch (error) {
      console.log(`FAILED ${unit}: ${error.message}${error.message.includes("the page reported errors") || unregistered.has(unit) ? "" : await complaints(unit).catch(() => "")}`)
      unread.push(unit)
    }
  }
  // Without its browser every fixture seems to fail, and that says nothing about them.
  if (unread.length) await (await browser.newPage()).dispose()
} finally {
  await stop()
}
// Only a run that came to its end says which units could not be read. Without this file nothing of it counts.
writeFileSync(join(out, "unread.json"), JSON.stringify(unread))
