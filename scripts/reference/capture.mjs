/**
 * One reference read in one namespace: reset it, open a tab of its own, set
 * the window, theme and language, play the steps, wait for a still page and
 * read it into the cache.
 */

import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { LOCALE, TIMEZONE, clockScript, fixedNow, seededRandomScript, settlePage, steadyCssScript, trackDataRequests } from "../lib/steady-page.mjs"
import { DEFAULT_MODEL } from "../verify/stand.mjs"
import { runStep } from "../verify/steps.mjs"
import { readPage, watchScripts } from "./collect.mjs"
import { cropCapture } from "./crop.mjs"
import { dumpUnit } from "./unit-dump.mjs"
import { DPR, REPO_ROOT, reactRevision } from "./key.mjs"

const SYSTEM_THEMES = new Set(["dark", "light"])

/**
 * The theme a read needs on its namespace's server, a profile setting the
 * reset drops again: a named theme instead of the system's.
 */
export const themeSettings = ({ theme }) => (SYSTEM_THEMES.has(theme) ? {} : { useSystemTheme: false, themeId: theme })

/** Which `prefers-color-scheme` the page reports: a named theme's own variant, by its name. */
export const colorSchemeFor = (theme) => (SYSTEM_THEMES.has(theme) ? theme : /light/i.test(theme) ? "light" : "dark")

const saveSettings = async (apiUrl, values) => {
  if (!Object.keys(values).length) return
  const response = await fetch(`${apiUrl}/api/config/settings`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(values) })
  if (!response.ok) throw new Error(`Saving ${Object.keys(values).join(", ")} answered ${response.status}`)
  await response.body?.cancel()
}

/**
 * Every read shows the app as the design shots, `loop pair` and a Mac with overlay scrollbars do. With a visible bar the diff
 * library gives up its bottom inset, and a whole-page shot then hides the bar before the page is measured: heights no app has.
 */
const hideScrollbars = (page) => page.client.send("Emulation.setScrollbarsHidden", { hidden: true })

/**
 * Reads `key` in `namespace` into `dir`, written whole or not at all.
 * Returns the read's meta.
 */
export const capture = async ({ key, revision, namespace, browser, vocabulary, dir }) => {
  // The read is kept under `revision`: the app has to be that one from the page's load to the last read.
  const unchanged = () => {
    if (reactRevision().rev !== revision.rev) throw new Error("The React app's source changed while this read waited or ran, so it is not kept; read it again")
  }
  const startedAt = Date.now()
  const timings = {}
  const { stand } = namespace
  const reset = await stand.reset()
  if (reset?.failure) throw new Error(reset.failure)
  await saveSettings(stand.apiUrl, themeSettings(key))
  timings.reset = Date.now() - startedAt
  unchanged()
  mkdirSync(join(dir, ".."), { recursive: true })
  const staging = mkdtempSync(`${dir}.tmp-`)
  const page = await browser.newPage()
  const ctx = { page, stand, vocabulary, vars: { project: stand.project }, background: [], requests: new Set(), dir: staging, downloadDir: join(staging, "downloads"), shots: 0, artifacts: [], defaultModel: DEFAULT_MODEL }
  try {
    const requests = trackDataRequests(page.client)
    const scriptUrls = await watchScripts(page.client)
    await page.client.send("Page.addScriptToEvaluateOnNewDocument", { source: "try { localStorage.setItem('pwa-install-toast-dismissed', 'true') } catch {}" })
    await page.client.send("Page.addScriptToEvaluateOnNewDocument", { source: clockScript(fixedNow()) })
    await page.client.send("Page.addScriptToEvaluateOnNewDocument", { source: steadyCssScript() })
    await page.client.send("Emulation.setTimezoneOverride", { timezoneId: TIMEZONE })
    await page.client.send("Emulation.setLocaleOverride", { locale: LOCALE })
    await page.client.send("Emulation.setDeviceMetricsOverride", { width: key.width, height: key.height, deviceScaleFactor: DPR, mobile: false })
    await page.client.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: colorSchemeFor(key.theme) }, { name: "prefers-reduced-motion", value: "reduce" }] })
    await hideScrollbars(page)
    await page.client.send("Browser.grantPermissions", { permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"], origin: stand.uiUrl, browserContextId: page.browserContextId }).catch(() => undefined)
    await page.allowDownloads(ctx.downloadDir)
    const tabReady = Date.now()
    for (const [index, step] of key.steps.entries()) {
      try {
        await runStep(step, ctx)
      } catch (error) {
        throw new Error(`step ${index + 1} (${step.do}${step.on ? ` ${step.on}` : ""}): ${error.message}`)
      }
    }
    // The steps find controls by their English labels, so the language
    // changes once they are done; the app takes it from the server live.
    if (key.lang !== "en") {
      await saveSettings(stand.apiUrl, { locale: key.lang })
      if (!await page.poll(`document.documentElement.lang === ${JSON.stringify(key.lang)}`, 15_000)) throw new Error(`The app did not switch to "${key.lang}"; is it a locale the app has?`)
    }
    timings.steps = Date.now() - tabReady
    let settleStart = Date.now()
    const settled = await settlePage({ evaluate: (expression) => page.evaluate(expression), pending: requests.pending })
    timings.settle = Date.now() - settleStart
    if (page.sourceUpdates.length) throw new Error(`The app's source changed during the read (${[...new Set(page.sourceUpdates)].join(", ")}), so it is not kept; read it again`)
    settleStart = Date.now()
    const meta = {
      target: key.target, state: key.state, theme: key.theme, lang: key.lang, width: key.width, height: key.height, dpr: DPR,
      rev: revision.rev, head: revision.head, dirty: revision.dirty,
      capturedAt: new Date().toISOString(), namespace: namespace.index,
      settled: settled.settled,
      pageErrors: [...new Set(page.consoleErrors)].slice(0, 5),
    }
    if (!settled.settled) meta.unsettled = settled
    const read = await readPage(page, staging, { repoRoot: REPO_ROOT, scriptUrls, meta: { target: key.target, state: key.state, theme: key.theme, lang: key.lang } })
    timings.read = Date.now() - settleStart
    timings.total = Date.now() - startedAt
    Object.assign(meta, read.counts, { timings: { ...timings, ...Object.fromEntries(Object.entries(read.timings).map(([name, ms]) => [`read.${name}`, ms])) }, steps: key.steps })
    writeFileSync(join(staging, "meta.json"), JSON.stringify(meta, null, 1))
    unchanged()
    rmSync(ctx.downloadDir, { recursive: true, force: true })
    // Two reads of the same key: the first one to finish stays.
    if (existsSync(dir)) rmSync(staging, { recursive: true, force: true })
    else renameSync(staging, dir)
    return meta
  } catch (error) {
    rmSync(staging, { recursive: true, force: true })
    throw error
  } finally {
    for (const task of ctx.background) task.stop()
    await Promise.all(ctx.background.map((task) => task.done))
    await page.dispose()
  }
}

/**
 * Reads a unit's fixture page (packages/nsh/reference/react, served from
 * `fixtureUrl`) into `dir`: `shot.png`, `tree.json` and `owners.json` cut to
 * the fixture (`window.png` is the whole window), and `unit-layout.json`, the
 * unit dump packages/nsh's tests and theme writer read. `revisionNow` is the
 * fixture page's revision as it is now; a change during the read is refused.
 */
export const captureUnit = async ({ key, revision, revisionNow, browser, fixtureUrl, dir }) => {
  const startedAt = Date.now()
  const unchanged = () => {
    if (revisionNow().rev !== revision.rev) throw new Error("The fixture page's source changed while this read ran, so it is not kept; read it again")
  }
  mkdirSync(join(dir, ".."), { recursive: true })
  const staging = mkdtempSync(`${dir}.tmp-`)
  const page = await browser.newPage()
  try {
    const requests = trackDataRequests(page.client)
    const scriptUrls = await watchScripts(page.client)
    await page.client.send("Page.addScriptToEvaluateOnNewDocument", { source: steadyCssScript() })
    await page.client.send("Page.addScriptToEvaluateOnNewDocument", { source: seededRandomScript() })
    await page.client.send("Emulation.setDeviceMetricsOverride", { width: key.width, height: key.height, deviceScaleFactor: DPR, mobile: false })
    await page.client.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: key.theme }, { name: "prefers-reduced-motion", value: "reduce" }] })
    await hideScrollbars(page)
    await page.navigate(`${fixtureUrl}?unit=${encodeURIComponent(key.unit)}&scheme=${key.theme}`)
    if (!await page.poll(`!!document.querySelector("#fixture [data-testid]")`, 60_000)) {
      const shown = await page.evaluate(`document.getElementById("fixture")?.innerText ?? ""`).catch(() => "")
      throw new Error(`The ${key.unit} fixture did not render${shown ? `: ${shown.slice(0, 120)}` : ""}; it is registered in packages/nsh/reference/react/fixtures/index.ts`)
    }
    const settled = await settlePage({ evaluate: (expression) => page.evaluate(expression), pending: requests.pending })
    // The NSH harness names its fixture view `fixture`; the page's #fixture gets the same test id to crop by.
    await page.evaluate(`document.getElementById("fixture").dataset.testid = "fixture"`)
    if (page.sourceUpdates.length) throw new Error(`The fixture's source changed during the read (${[...new Set(page.sourceUpdates)].join(", ")}), so it is not kept; read it again`)
    const read = await readPage(page, staging, { repoRoot: REPO_ROOT, scriptUrls, meta: { target: key.target, unit: key.unit, theme: key.theme }, wholePage: true })
    const dump = await dumpUnit(page)
    writeFileSync(join(staging, "unit-layout.json"), `${JSON.stringify({ source: "react", unit: key.unit, scheme: key.theme, scale: DPR, ...dump }, null, 2)}\n`)
    // The fixture alone, as the NSH side draws it: its box is the root of the tree and the screenshot.
    const fixture = cropCapture(staging, "testid=fixture")
    renameSync(join(staging, "shot.png"), join(staging, "window.png"))
    for (const name of ["shot.png", "tree.json", "owners.json"]) renameSync(join(fixture.dir, name), join(staging, name))
    rmSync(join(staging, "crops"), { recursive: true, force: true })
    const meta = {
      target: key.target, unit: key.unit, theme: key.theme, width: key.width, height: key.height, dpr: DPR,
      rev: revision.rev, head: revision.head, dirty: revision.dirty, capturedAt: new Date().toISOString(),
      fixture: fixture.bounds, settled: settled.settled, pageErrors: [...new Set(page.consoleErrors)].slice(0, 5),
      ...read.counts, unitNodes: dump.nodes.length, timings: { total: Date.now() - startedAt, ...read.timings },
    }
    writeFileSync(join(staging, "meta.json"), JSON.stringify(meta, null, 1))
    unchanged()
    if (existsSync(dir)) rmSync(staging, { recursive: true, force: true })
    else renameSync(staging, dir)
    return meta
  } catch (error) {
    rmSync(staging, { recursive: true, force: true })
    throw error
  } finally {
    await page.dispose()
  }
}
