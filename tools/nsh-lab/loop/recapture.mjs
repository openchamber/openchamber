// Draws React fixtures of this checkout and records them as `units/UNIT/react.SCHEME.layout.json` does.
//   node recapture.mjs OUT [--allow-page-errors] UNIT...
// The page and its reader are the reference stand's (scripts/reference). Vite serves the fixtures from source,
// so nothing is built and only the units asked for are compiled.
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join, resolve } from "node:path"
import process from "node:process"

const [out, ...rest] = process.argv.slice(2)
const allowed = rest.includes("--allow-page-errors"), units = rest.filter((unit) => unit !== "--allow-page-errors")
const REPO = resolve(process.env.LOOP_REPO)
const { createServer } = await import(join(REPO, "node_modules/vite/dist/node/index.js"))
const { startBrowser } = await import(join(REPO, "scripts/verify/browser.mjs"))
const { captureUnit } = await import(join(REPO, "scripts/reference/capture.mjs"))
const { buildKey } = await import(join(REPO, "scripts/reference/key.mjs"))

const NSH = join(REPO, "packages/nsh"), FIXTURES = join(NSH, "reference/react/fixtures")
const INDEX = join(FIXTURES, "index.ts"), indexed = readFileSync(INDEX, "utf8")

// No server stands behind the fixtures, so a store that asks for one gets the page itself. Every such unit says this.
const NO_SERVER = "the runtime returned a web page instead of an API response"
const SERVER = /^\/(api|auth|health)(\/|$)|^\/favicon\.ico$/

const IMPORT = /^import [\s\S]*?from "[^"]+";?/gm

/** The code that registers one unit's fixture. Most units have it only in their registration.md, and a state of
 * a unit in the one of its parent. An index of just this unit loads fast and no other fixture can break it. */
const registry = (unit) => {
  const listed = new RegExp(`^\\s*\\["${unit}", (\\w+)\\],`, "m").exec(indexed)
  if (listed) return module(indexed.match(IMPORT).filter((line) => new RegExp(`\\b${listed[1]}\\b`).test(line)), listed[0])
  let name = unit
  while (name && !existsSync(join(NSH, "units", name, "registration.md"))) name = name.slice(0, Math.max(0, name.lastIndexOf("-")))
  if (!name) throw new Error(`${unit} is neither in reference/react/fixtures/index.ts nor in a registration.md under units/`)
  const sections = readFileSync(join(NSH, "units", name, "registration.md"), "utf8").split(/^#+ /m).filter((section) => section.split("\n")[0].includes("reference/react/fixtures/index.ts"))
  const code = sections.flatMap((section) => [...section.matchAll(/^```\w*\n([\s\S]*?)^```/gm)].map((block) => block[1])).join("\n")
  const imports = code.match(IMPORT)
  if (!imports) throw new Error(`units/${name}/registration.md does not say how to register its React fixture`)
  return module(imports, imports.reduce((rest, line) => rest.replace(line, ""), code))
}
const module = (imports, entries) => `import type { ComponentType } from "react";\n${imports.join("\n")}\nexport const fixtures = new Map<string, ComponentType>([${entries}]);`
const registries = new Map(units.map((unit) => [unit, registry(unit)]))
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
    const parts = units.map((unit) => `  "${unit}": () => import("./__loop_${unit}.ts"),`).join("\n")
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
      if (attempt === 4 || !/changed during the read|Execution context|find context|navigated|no reply/.test(error.message)) throw error
      console.log(`  again: ${error.message.slice(0, 120)}`)
    }
  }
}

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

let failed = 0, opened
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
      for (const theme of ["dark", "light"]) {
        const { dir, meta } = await read(unit, theme)
        const errors = [...new Set(opened.consoleErrors)].filter((error) => !error.includes(NO_SERVER)).map((error) => `\n    ${error.slice(0, 400)}`).join("")
        // A fixture can draw and still have thrown in an effect, which leaves half of what it should show.
        if (errors && !allowed) throw new Error(`${theme} drew ${meta.unitNodes} elements, but the page reported errors. --allow-page-errors stores it all the same.${errors}`)
        if (errors) console.log(`errors on the page of ${unit} ${theme}, allowed:${errors}`)
        copyFileSync(join(dir, "unit-layout.json"), join(out, `${unit}.${theme}.json`))
        copyFileSync(join(dir, "shot.png"), join(out, `${unit}.${theme}.png`))
        console.log(`read  ${unit} ${theme}: ${meta.unitNodes} elements in ${(meta.timings.total / 1000).toFixed(1)}s${meta.settled ? "" : ", still loading or moving after 15 s"}`)
      }
    } catch (error) {
      failed += 1
      console.log(`FAILED ${unit}: ${error.message}${error.message.includes("the page reported errors") ? "" : await complaints(unit).catch(() => "")}`)
    }
  }
} finally {
  await stop()
}
process.exitCode = failed ? 1 : 0
