import assert from "node:assert/strict"
import { Page } from "../../../../scripts/design/shots.mjs"
import { launchChrome, reservePort, resolveChrome, resolveProfileDir, wait } from "../../../../scripts/perf/cdp.mjs"

const [address, firstId, firstText, secondId, secondText, project = ""] = process.argv.slice(2)
assert(address && firstId && firstText && secondId && secondText && firstId !== secondId,
  "Usage: node web-session-route.test.mjs <url> <first session ID> <first transcript text> <second session ID> <second transcript text> [project path]")

const route = new URL(address)
const first = { id: firstId, text: firstText }
const second = { id: secondId, text: secondText }
const sessionUrl = new URL(route)
sessionUrl.searchParams.set("session", first.id)
const profile = resolveProfileDir(undefined, "nsh-web-session-route")
const port = await reservePort()
const chrome = launchChrome({ chrome: resolveChrome(process.env.CHROME_BINARY), profileDir: profile.dir, port, headless: true })
profile.removeAfter(chrome)
let page

function inspectSession({ id, text }) {
  const rows = [...document.querySelectorAll(`[data-testid$=":session:${CSS.escape(id)}"]`)]
  const transcript = document.querySelector('[data-testid="transcript"]')
  return {
    addressSession: new URLSearchParams(location.search).get("session"),
    selection: rows.some((row) => row.getBoundingClientRect().height > 0
      && getComputedStyle(row).backgroundColor !== "rgba(0, 0, 0, 0)"),
    transcript: transcript?.getBoundingClientRect().height > 0 && transcript.innerText.includes(text),
    timeOrigin: performance.timeOrigin,
  }
}

function inspectDraft() {
  const draft = document.querySelector('[data-testid="composer-form"]:has([data-testid="composer-form-draft-title"])')
  const composer = draft?.querySelector('[data-testid="chat-input"]')
  const transcript = document.querySelector('[data-testid="transcript"]')
  const selected = [...document.querySelectorAll('[data-testid^="session-node-item-"]')].some((row) =>
    /:session:ses_[\w-]+$/.test(row.getAttribute("data-testid"))
    && row.getBoundingClientRect().height > 0
    && getComputedStyle(row).backgroundColor !== "rgba(0, 0, 0, 0)")
  return {
    addressSession: new URLSearchParams(location.search).get("session"),
    draftComposer: Boolean(composer?.getBoundingClientRect().height),
    transcript: Boolean(transcript?.getBoundingClientRect().height),
    selected,
    timeOrigin: performance.timeOrigin,
  }
}

async function expectView(stage, expression, matches) {
  const deadline = Date.now() + 30_000
  let actual
  while (Date.now() < deadline) {
    try {
      actual = await page.evaluate(expression)
    } catch (error) {
      if (!/Inspected target navigated|Cannot find context|Execution context was destroyed/.test(error.message)) throw error
      await wait(100)
      continue
    }
    if (matches(actual)) {
      console.log(`PASS ${stage}`)
      return actual.timeOrigin
    }
    await wait(100)
  }
  throw new Error(`${stage}: unexpected browser state ${JSON.stringify(actual)}`)
}

function expectSession(stage, session, matchesDocument = () => true) {
  return expectView(`${stage}: ${session.id}`, `(${inspectSession})(${JSON.stringify(session)})`, (view) =>
    view?.addressSession === session.id && view.selection && view.transcript && matchesDocument(view.timeOrigin))
}

function expectDraft(stage, documentTimeOrigin) {
  return expectView(stage, `(${inspectDraft})()`, (view) => view?.addressSession === null
    && view.draftComposer && !view.transcript && !view.selected && view.timeOrigin === documentTimeOrigin)
}

async function selectSession(session) {
  const point = await page.evaluate(`((id) => {
    const rows = document.querySelectorAll(\`[data-testid$=":session:\${CSS.escape(id)}-main"]\`);
    for (const row of rows) {
      const { left, top, width, height } = row.getBoundingClientRect();
      if (width && height && top >= 0 && top + height <= innerHeight) return { x: left + width / 2, y: top + height / 2 };
    }
    return null;
  })(${JSON.stringify(session.id)})`)
  assert(point, `Missing visible session ${session.id}`)
  await page.mouse("mouseMoved", point)
  await page.mouse("mousePressed", point, { button: "left", buttons: 1, clickCount: 1 })
  await page.mouse("mouseReleased", point, { button: "left", buttons: 0, clickCount: 1 })
  await page.mouse("mouseMoved", { x: 720, y: 450 })
}

try {
  page = await Page.open(port)
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 })
  await page.client.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
    if (location.origin !== ${JSON.stringify(route.origin)} || window !== window.top) return;
    for (const id of ["dev.openchamber.nsh.testbuild", "openchamber.nsh.testbuild"]) {
      localStorage.setItem("nsh:" + id + ":openchamber.nsh.testbuild.connection",
        JSON.stringify({ server: location.origin, project: ${JSON.stringify(project)}, token: "" }));
    }
  })()` })
  await page.navigate(sessionUrl.href)
  const firstDocument = await expectSession("cold session link", first)
  await page.client.send("Page.reload")
  const reloadedDocument = await expectSession("reload", first, (origin) => origin !== firstDocument)

  await selectSession(second)
  const sameDocument = (origin) => origin === reloadedDocument
  await expectSession("select another session", second, sameDocument)
  await page.evaluate("history.back()")
  await expectSession("browser back", first, sameDocument)
  await page.evaluate("history.forward()")
  await expectSession("browser forward", second, sameDocument)

  await page.navigate(sessionUrl.href)
  const draftFlowDocument = await expectSession("link beats the last selected session", first, (origin) => origin !== reloadedDocument)
  const sameDraftFlowDocument = (origin) => origin === draftFlowDocument
  await page.click('[data-testid="shell-titlebar-new-session"]')
  await expectDraft("new-session draft has its own history entry", draftFlowDocument)
  await selectSession(second)
  await expectSession("select a session from the draft", second, sameDraftFlowDocument)
  await page.evaluate("history.back()")
  await expectDraft("browser back restores the draft composer", draftFlowDocument)
  await page.evaluate("history.back()")
  await expectSession("browser back from the draft", first, sameDraftFlowDocument)
  await page.evaluate("history.forward()")
  await expectDraft("browser forward restores the draft composer", draftFlowDocument)
  await page.evaluate("history.forward()")
  await expectSession("browser forward from the draft", second, sameDraftFlowDocument)

  await page.navigate(route.href)
  await expectSession("startup without a route restores the last session", second, (origin) => origin !== draftFlowDocument)

  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 })
  await page.client.send("Emulation.setTouchEmulationEnabled", { enabled: true })
  await page.navigate(sessionUrl.href)
  const phoneDocument = await expectView("hosted phone cold session link", `(() => ({
    text: document.querySelector('[data-testid="transcript"]')?.innerText,
    timeOrigin: performance.timeOrigin,
  }))()`, (view) => view?.text?.includes(first.text))
  await page.click('[aria-label="Open sessions and projects"]')
  await page.waitFor(`(() => {
    const button = document.querySelector('[data-testid="mobile-sessions-new-chat"]');
    const bounds = button?.getBoundingClientRect();
    return bounds?.width && button.contains(document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2));
  })()`)
  await page.click('[data-testid="mobile-sessions-new-chat"]')
  await expectView("hosted phone keeps the draft entry after the drawer closes", `(() => ({
    addressSession: new URLSearchParams(location.search).get("session"),
    drawer: Boolean(document.querySelector('[data-testid="mobile-sessions-new-chat"]')),
    transcript: Boolean(document.querySelector('[data-testid="transcript"]')),
    timeOrigin: performance.timeOrigin,
  }))()`, (view) => view?.addressSession === null && !view.drawer && !view.transcript && view.timeOrigin === phoneDocument)
} finally {
  page?.client.close()
  chrome.kill()
}
