// One headless Chrome with a fresh page per app, for scenarios that play in React and in NSH alike.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import process from "node:process"

const REPO = process.env.LOOP_REPO
export const WORK = process.env.LOOP_WORK
const { launchChrome, reservePort, resolveChrome, resolveProfileDir, wait, CdpClient } = await import(join(REPO, "scripts/perf/cdp.mjs"))
export const { clockScript, steadyCssScript, LOCALE, TIMEZONE, fixedNow } = await import(join(REPO, "scripts/lib/steady-page.mjs"))
const { Page } = await import(join(REPO, "scripts/design/shots.mjs"))
export { wait }

const KIT = readFileSync(new URL("./page-kit.js", import.meta.url), "utf8")
// A server has no mouse, and NSH would take its page for a touch screen.
const MOUSE = "--blink-settings=primaryPointerType=4,availablePointerTypes=4,primaryHoverType=2,availableHoverTypes=2"
const PROJECT = join(REPO, "tmp/ui-shots/project")

export const readState = () => {
  const ports = JSON.parse(readFileSync(join(WORK, "ports.json"), "utf8"))
  const stand = JSON.parse(readFileSync(join(WORK, "stand.json"), "utf8"))
  return { ...ports, server: stand.server, sessions: stand.sessions, repo: PROJECT, project: PROJECT }
}

const MODIFIERS = { alt: 1, ctrl: 2, meta: 4, shift: 8 }
const KEYS = {
  Escape: { code: "Escape", keyCode: 27 }, Enter: { code: "Enter", keyCode: 13 }, Backspace: { code: "Backspace", keyCode: 8 },
  End: { code: "End", keyCode: 35 }, Home: { code: "Home", keyCode: 36 }, Tab: { code: "Tab", keyCode: 9 },
  ArrowUp: { code: "ArrowUp", keyCode: 38 }, ArrowDown: { code: "ArrowDown", keyCode: 40 }, ArrowLeft: { code: "ArrowLeft", keyCode: 37 }, ArrowRight: { code: "ArrowRight", keyCode: 39 },
  " ": { code: "Space", keyCode: 32 },
}
// The shifted characters of a US keyboard: the character, the key it sits on, and its key code.
const SHIFTED = {
  "!": ["Digit1", 49], "@": ["Digit2", 50], "#": ["Digit3", 51], "$": ["Digit4", 52], "%": ["Digit5", 53], "^": ["Digit6", 54],
  "&": ["Digit7", 55], "*": ["Digit8", 56], "(": ["Digit9", 57], ")": ["Digit0", 48], "_": ["Minus", 189], "+": ["Equal", 187],
  "{": ["BracketLeft", 219], "}": ["BracketRight", 221], "|": ["Backslash", 220], ":": ["Semicolon", 186], '"': ["Quote", 222],
  "<": ["Comma", 188], ">": ["Period", 190], "?": ["Slash", 191], "~": ["Backquote", 192],
}

export class Side {
  constructor(page, kind) {
    this.page = page
    this.kind = kind
    this.errors = []
    this.exceptions = []
    page.client.on("Runtime.exceptionThrown", ({ exceptionDetails }) => {
      this.exceptions.push((exceptionDetails?.exception?.description ?? exceptionDetails?.text ?? "uncaught browser exception").slice(0, 400))
    })
    page.client.on("Runtime.consoleAPICalled", ({ type, args }) => {
      if (type === "error" || type === "assert") this.errors.push(args.map((arg) => arg.value ?? arg.description ?? arg.type).join(" ").slice(0, 400))
    })
  }

  async evaluate(expression) {
    try {
      return await this.page.evaluate(expression)
    } catch (error) {
      throw new Error(`${error.message} [expression: ${String(expression).slice(0, 300)}]`)
    }
  }

  async prepare({ theme, viewport, now, connection, touch = false, locale = LOCALE, reducedMotion = false }) {
    const { client } = this.page
    await client.send("Page.addScriptToEvaluateOnNewDocument", { source: clockScript(now) })
    await client.send("Page.addScriptToEvaluateOnNewDocument", { source: steadyCssScript() })
    await client.send("Page.addScriptToEvaluateOnNewDocument", { source: KIT })
    await client.send("Emulation.setTimezoneOverride", { timezoneId: TIMEZONE })
    await client.send("Emulation.setLocaleOverride", { locale })
    if (locale !== LOCALE) await client.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `(() => {
        if (window !== window.top) return
        const preference = JSON.stringify({locale: ${JSON.stringify(locale)}})
        for (const prefix of ["", "nsh:dev.openchamber.nsh.testbuild:", "nsh:openchamber.nsh.testbuild:"]) {
          localStorage.setItem(prefix + "openchamber.i18n.v1", preference)
        }
      })()`,
    })
    await client.send("Emulation.setDeviceMetricsOverride", { ...viewport, mobile: touch })
    if (touch) await client.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 })
    await client.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }, { name: "prefers-reduced-motion", value: reducedMotion ? "reduce" : "no-preference" }] })
    if (this.kind !== "react") {
      await client.send("Page.addScriptToEvaluateOnNewDocument", {
        source: `(() => {
          if (window !== window.top) return
          for (const id of ["dev.openchamber.nsh.testbuild", "openchamber.nsh.testbuild"]) {
            localStorage.setItem("nsh:" + id + ":openchamber.nsh.testbuild.connection", JSON.stringify({ server: location.origin, project: ${JSON.stringify(connection.project)}, token: "" }));
          }
        })()`,
      })
    }
  }

  async open(state, query = "") {
    await this.page.navigate(`http://127.0.0.1:${state[this.kind]}/${query}`)
  }

  text() { return this.evaluate("window.__kit.text()") }

  async waitText(text, { timeoutMs = 20_000, gone = false } = {}) {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      const has = (await this.text()).includes(text)
      if (gone ? !has : has) return
      await wait(100)
    }
    throw new Error(`${this.kind}: timed out waiting for the text "${text}"${gone ? " to go away" : ""}`)
  }

  async find(spec) { return this.evaluate(`window.__kit.find(${JSON.stringify(spec)}).map(window.__kit.center)`) }

  count(spec) { return this.evaluate(`window.__kit.find(${JSON.stringify(spec)}).length`) }

  async wait(spec, { timeoutMs = 20_000, gone = false } = {}) {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      const found = await this.count(spec)
      if (gone ? found === 0 : found > 0) return found
      await wait(100)
    }
    throw new Error(`${this.kind}: timed out waiting for ${JSON.stringify(spec)}${gone ? " to go away" : ""}`)
  }

  // The center of the element, waiting for it to appear as a user would.
  async point(spec, { index = 0, timeoutMs = 20_000 } = {}) {
    await this.wait(spec, { timeoutMs })
    const found = await this.find(spec)
    if (!found[index]) throw new Error(`${this.kind}: no visible element for ${JSON.stringify(spec)}`)
    return found[index]
  }

  async hover(spec, options) {
    const point = await this.point(spec, options)
    await this.page.mouse("mouseMoved", { x: point.cx, y: point.cy })
    return point
  }

  // `spec` may also be a place, { x, y }. A hand needs a moment over the control and on the button. The first
  // time a pointer comes to a page NSH rebuilds what answers to hover, and a press in that moment is lost; a hand
  // moves over the page long before it presses.
  async click(spec, { button = "left", index = 0, modifiers = [] } = {}) {
    const found = spec.x === undefined ? await this.point(spec, { index }) : { cx: spec.x, cy: spec.y }
    const point = { x: found.cx, y: found.cy }
    const mask = modifiers.reduce((sum, name) => sum | MODIFIERS[name], 0)
    const send = (type, buttons) => this.page.client.send("Input.dispatchMouseEvent", { type, ...point, button, buttons, clickCount: 1, modifiers: mask })
    await this.page.mouse("mouseMoved", point)
    await wait(this.pointed ? 60 : 400)
    this.pointed = true
    await send("mousePressed", button === "right" ? 2 : 1)
    await wait(40)
    await send("mouseReleased", 0)
    return point
  }

  // A hand does not wait for the page: Chrome answers an input when the page has handled it, and a slow page would
  // otherwise get a slower hand. A page that is gone fails its answers before the last step, so each is caught at once.
  async paced(steps, ms, send) {
    const started = Date.now(), sent = []
    let failed
    for (let step = 1; step <= steps && !failed; step += 1) {
      sent.push(send(step).catch((error) => { failed ??= error }))
      await wait(Math.max(0, started + (ms * step) / steps - Date.now()))
    }
    await Promise.all(sent)
    if (failed) throw failed
  }

  // Turns the wheel over the element: `y` pixels down, `x` pixels right. A notch waits until the page has drawn the
  // one before, because Chrome merges notches that pile up. The pace is slow enough for both apps: at 32 ms React kept up
  // and NSH took 66, so the recording showed the speed of the test and not of the scrolling.
  async wheel(spec, { x = 0, y = 0, steps = 6, index = 0 } = {}) {
    const point = spec.x === undefined ? await this.point(spec, { index }).then(({ cx, cy }) => ({ x: cx, y: cy })) : { x: spec.x, y: spec.y }
    for (let step = 0; step < steps; step += 1) {
      const pause = wait(100)
      await this.page.client.send("Input.dispatchMouseEvent", { type: "mouseWheel", ...point, deltaX: x / steps, deltaY: y / steps })
      await this.evaluate("new Promise((done) => requestAnimationFrame(() => done(true)))")
      await pause
    }
    return point
  }

  // Presses on the element, moves by { x, y } pixels in `steps` over about `ms`, and lets go. `during` runs before
  // letting go, for a picture. Drags by pointer events; a browser's own drag and drop (draggable="true") is not this.
  async drag(spec, { x = 0, y = 0, steps = 12, ms = 240, index = 0, during } = {}) {
    const from = spec.x === undefined ? await this.point(spec, { index }).then(({ cx, cy }) => ({ x: cx, y: cy })) : { x: spec.x, y: spec.y }
    const send = (type, part, buttons) => this.page.client.send("Input.dispatchMouseEvent", { type, x: from.x + x * part, y: from.y + y * part, button: "left", buttons, clickCount: type === "mouseMoved" ? 0 : 1 })
    await this.page.mouse("mouseMoved", from)
    await wait(this.pointed ? 60 : 400)
    this.pointed = true
    await send("mousePressed", 0, 1)
    await wait(40)
    await this.paced(steps, ms, (step) => send("mouseMoved", step / steps, 1))
    await during?.()
    await send("mouseReleased", 1, 0)
    return from
  }

  // Clicks a text field on its first line, `fromRight` pixels before the line's end: where the
  // NSH editor takes the focus (its line, not the padding around it) and no placeholder text lies.
  async clickLine(spec, { fromRight = 24 } = {}) {
    await this.wait(spec, { timeoutMs: 20_000 })
    const found = (await this.find(spec))[0]
    if (!found) throw new Error(`${this.kind}: no visible element for ${JSON.stringify(spec)}`)
    const point = { x: found.x + found.w - fromRight, y: found.y + found.h / 2 }
    await this.page.mouse("mouseMoved", point)
    await this.page.mouse("mousePressed", point, { button: "left", buttons: 1, clickCount: 1 })
    await wait(40)
    await this.page.mouse("mouseReleased", point, { button: "left", buttons: 0, clickCount: 1 })
    await wait(250)
    return point
  }

  async press(key, modifiers = []) {
    let mask = modifiers.reduce((sum, name) => sum | MODIFIERS[name], 0)
    const known = KEYS[key]
    const isChar = !known && key.length === 1
    let code = known?.code ?? (isChar ? (/[a-z]/i.test(key) ? `Key${key.toUpperCase()}` : `Digit${key}`) : key)
    let keyCode = known?.keyCode ?? (isChar ? key.toUpperCase().charCodeAt(0) : 0)
    if (isChar && SHIFTED[key]) {
      [code, keyCode] = SHIFTED[key]
      mask |= MODIFIERS.shift
    }
    const base = { key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode, modifiers: mask }
    const text = isChar && !(mask & (MODIFIERS.meta | MODIFIERS.ctrl | MODIFIERS.alt)) ? key : known?.code === "Space" ? " " : undefined
    const down = { type: text ? "keyDown" : "rawKeyDown", ...base }
    if (text) down.text = text
    await this.page.client.send("Input.dispatchKeyEvent", down)
    await this.page.client.send("Input.dispatchKeyEvent", { type: "keyUp", ...base })
  }

  // Types as a keyboard would, a character at a time, so autocomplete triggers fire as they do for a user.
  async type(text) {
    for (const char of text) await this.press(char === " " ? " " : char)
  }

  // Pastes, as a clipboard would: no per-key triggers.
  async paste(text) { await this.page.client.send("Input.insertText", { text }) }

  async away() { await this.page.mouse("mouseMoved", { x: 1, y: 1 }) }

  async settle() { return this.page.settle() }

  async shot(file) { await this.page.screenshot(file) }

  texts() { return this.evaluate("window.__kit.texts()") }
  controls() { return this.evaluate("window.__kit.controls()") }
}

export const launch = async ({ touch = false } = {}) => {
  const port = await reservePort()
  const profile = resolveProfileDir(undefined, "nsh-loop")
  const child = launchChrome({ chrome: resolveChrome(process.env.CHROME_BINARY), profileDir: profile.dir, port, headless: true, extraArgs: ["--window-size=1454,841", "--hide-scrollbars", `--lang=${LOCALE}`, ...(touch ? [] : [MOUSE])] })
  profile.removeAfter(child)
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`)
      if (response.ok) break
    } catch {
      // Not listening yet.
    }
    if (child.exitCode !== null) throw new Error(`Chrome exited with ${child.exitCode}`)
    await wait(200)
  }
  const stop = async () => {
    if (child.exitCode !== null) return
    child.kill("SIGTERM")
    for (let attempt = 0; attempt < 40 && child.exitCode === null; attempt += 1) await wait(250)
    if (child.exitCode === null) child.kill("SIGKILL")
  }
  return { port, stop }
}

// One fresh browser context with one page in it.
export const openSide = async (chromePort, kind) => {
  const browser = await (await fetch(`http://127.0.0.1:${chromePort}/json/version`)).json()
  const root = new CdpClient(browser.webSocketDebuggerUrl)
  await root.connect()
  const { browserContextId } = await root.send("Target.createBrowserContext", { disposeOnDetach: false })
  const page = await Page.open(chromePort, browserContextId)
  await page.client.send("Page.bringToFront")
  const side = new Side(page, kind)
  const close = async () => {
    page.close()
    await root.send("Target.disposeBrowserContext", { browserContextId }).catch(() => undefined)
    root.close()
  }
  return { side, close }
}
