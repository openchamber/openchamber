// One headless Chrome with a fresh page per app, for scenarios that play in React and in NSH alike.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import process from "node:process"

const REPO = process.env.LOOP_REPO
export const WORK = process.env.LOOP_WORK
const { launchChrome, resolveChrome, resolveProfileDir, wait, CdpClient } = await import(join(REPO, "scripts/perf/cdp.mjs"))
export const { clockScript, steadyCssScript, LOCALE, TIMEZONE, fixedNow } = await import(join(REPO, "scripts/lib/steady-page.mjs"))
const { Page } = await import(join(REPO, "scripts/design/shots.mjs"))
export { wait }

/** JSON on one line. `readline` also ends a line at these two characters, and a note can contain them. */
export const oneLine = (value) => JSON.stringify(value).replaceAll("\u2028", "\\u2028").replaceAll("\u2029", "\\u2029")
/** An error of a step that did not find something. `wanted` is what it looked for, so the report can name what comes near. */
const missing = (message, spec) => Object.assign(new Error(message), { wanted: spec })
/** Begins the line with which side.mjs answers play.mjs. */
export const MARK = "\u001eloop "

const KIT = readFileSync(new URL("./page-kit.js", import.meta.url), "utf8")
const HELD = readFileSync(new URL("./held-clock.js", import.meta.url), "utf8")
// Exact in binary at any size of the clock, and no divisor of the usual 100, 150 or 200 ms, so nothing ends on the edge of a frame.
const FRAME = 16.625
const inTime = (promise, what, ms = 15_000) => {
  let timer
  return Promise.race([promise, new Promise((_, fail) => { timer = setTimeout(() => fail(new Error(`held clock: ${what} took over ${ms} ms`)), ms) })]).finally(() => clearTimeout(timer))
}
// A server has no mouse, and NSH would take its page for a touch screen.
const MOUSE = "--blink-settings=primaryPointerType=4,availablePointerTypes=4,primaryHoverType=2,availableHoverTypes=2"
const PROJECT = join(REPO, "tmp/ui-shots/project")

export const readState = () => {
  const ports = JSON.parse(readFileSync(join(process.env.LOOP_STAND, "ports.json"), "utf8"))
  const stand = JSON.parse(readFileSync(join(process.env.LOOP_STAND, "stand.json"), "utf8"))
  return { ...ports, server: stand.server, sessions: stand.sessions, repo: PROJECT, project: PROJECT }
}

const MODIFIERS = { alt: 1, ctrl: 2, meta: 4, shift: 8 }
const KEYS = {
  Escape: { code: "Escape", keyCode: 27 }, Enter: { code: "Enter", keyCode: 13 }, Backspace: { code: "Backspace", keyCode: 8 },
  End: { code: "End", keyCode: 35 }, Home: { code: "Home", keyCode: 36 }, Tab: { code: "Tab", keyCode: 9 },
  ArrowUp: { code: "ArrowUp", keyCode: 38 }, ArrowDown: { code: "ArrowDown", keyCode: 40 }, ArrowLeft: { code: "ArrowLeft", keyCode: 37 }, ArrowRight: { code: "ArrowRight", keyCode: 39 },
  " ": { code: "Space", keyCode: 32 },
}
// The other keys of a US keyboard that write a character. Their key codes are not the codes of the characters: 46 is a dot in ASCII and Delete on a keyboard.
const SIGNS = {
  "-": ["Minus", 189], "=": ["Equal", 187], "[": ["BracketLeft", 219], "]": ["BracketRight", 221], "\\": ["Backslash", 220], ";": ["Semicolon", 186],
  "'": ["Quote", 222], ",": ["Comma", 188], ".": ["Period", 190], "/": ["Slash", 191], "`": ["Backquote", 192],
}
// The shifted characters: the character, the key it sits on, and its key code.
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
    this.late = []
    this.frames = 0
    this.steps = []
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

  async prepare({ theme, viewport, now, connection, touch = false, locale = LOCALE, reducedMotion = false, held = false }) {
    const { client } = this.page
    await client.send("Page.addScriptToEvaluateOnNewDocument", { source: clockScript(now) })
    if (held) await client.send("Page.addScriptToEvaluateOnNewDocument", { source: HELD })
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
    const asked = this.neighbours === false && !/[?&]read-neighbours=/.test(query) ? `${query}${query.includes("?") ? "&" : "?"}read-neighbours=off` : query
    await this.page.navigate(`http://127.0.0.1:${state[this.kind]}/${asked}`)
  }

  /** Takes the page's time into our hands until the page closes, so it passes only in `pause` and one frame at a time. */
  async hold() {
    if (this.going) return
    // Chrome never reports the manifest finished.
    const { client } = this.page, going = this.going = new Map()
    client.on("Network.requestWillBeSent", ({ requestId, type, request }) => { if (["Fetch", "XHR", "Script"].includes(type) && !/\.webmanifest\b/.test(request.url)) going.set(requestId, request.url) })
    client.on("Network.responseReceived", ({ requestId, response }) => { if (/event-stream/.test(response.mimeType ?? "")) going.delete(requestId) })
    for (const end of ["loadingFinished", "loadingFailed"]) client.on(`Network.${end}`, ({ requestId }) => going.delete(requestId))
    await client.send("Animation.enable")
    await client.send("Animation.setPlaybackRate", { playbackRate: 0 })
    await this.evaluate("window.__clock.hold()")
    await this.follow()
  }

  /** Until the page and the server have done what follows from the last input or frame. No time passes for the page. */
  async follow() {
    for (let round = 0; round < 40; round += 1) {
      await inTime(this.evaluate("window.__clock.settle()"), "settling")
      if (!this.going.size) return
      const until = Date.now() + 3000
      while (this.going.size && Date.now() < until) await wait(2)
      // Late from here on, so what it brings lands in whichever frame is next.
      if (this.going.size) { this.late.push(...this.going.values()); this.going.clear() }
    }
  }

  async frame() {
    await this.follow()
    const at = await inTime(this.evaluate(`window.__clock.frame(${FRAME})`), "a frame")
    this.frames += 1
    await this.follow()
    await this.onFrame?.(at)
  }

  /** Does `action` and gives back what it returns. Scenarios name their steps with it. */
  async timed(label, action) {
    const used = await this.busy?.(), began = performance.now()
    const answer = await action()
    const ms = performance.now() - began
    if (this.busy) this.steps.push([label, ms, (await this.busy() - used) * 1000])
    return answer
  }

  /** Waits as `wait` does. On a held clock that much time passes for the page, however long it takes. */
  async pause(ms) {
    if (!this.going) return wait(ms)
    for (let frames = Math.ceil(ms / FRAME); frames > 0; frames -= 1) await this.frame()
  }

  /** Whether `ms` are not over yet, in the page's own time on a held clock: it passes several times slower than ours. */
  patience(ms) {
    if (!this.going) { const deadline = Date.now() + ms; return () => Date.now() < deadline }
    const last = this.frames + Math.ceil(ms / FRAME)
    return () => this.frames < last
  }

  /** What moves under `root` while `action` plays, by `record` of the page kit. */
  async record(root, ms, contents, action) {
    const recorded = this.evaluate(`window.__kit.record(${JSON.stringify(root)}, ${ms}, ${contents})`)
    recorded.catch(() => undefined) // An action that throws closes the page; the action's own error is the one to show.
    // The recorder listens before the first input is sent. A busy page can take a key before an earlier evaluate, which Chrome sends another way.
    await this.evaluate("1")
    await action()
    if (this.going) {
      let done = false
      const ended = () => { done = true }
      recorded.then(ended, ended)
      // The recorder waits 8 s of the page's time for an input before it says that none came.
      for (let frames = Math.ceil((ms + 9000) / FRAME); frames > 0 && !done; frames -= 1) await this.frame()
      return inTime(recorded, "the recording")
    }
    return recorded
  }

  text() { return this.evaluate("window.__kit.text()") }

  async waitText(text, { timeoutMs = 20_000, gone = false } = {}) {
    for (const left = this.patience(timeoutMs); left(); await this.pause(100)) {
      const has = (await this.text()).includes(text)
      if (gone ? !has : has) return
    }
    throw missing(`${this.kind}: timed out waiting for the text "${text}"${gone ? " to go away" : ""}`, { contains: text })
  }

  async find(spec) { return this.evaluate(`window.__kit.find(${JSON.stringify(spec)}).map(window.__kit.center)`) }

  count(spec) { return this.evaluate(`window.__kit.find(${JSON.stringify(spec)}).length`) }

  async wait(spec, { timeoutMs = 20_000, gone = false } = {}) {
    for (const left = this.patience(timeoutMs); left(); await this.pause(100)) {
      const found = await this.count(spec)
      if (gone ? found === 0 : found > 0) return found
    }
    throw missing(`${this.kind}: timed out waiting for ${JSON.stringify(spec)}${gone ? " to go away" : ""}`, spec)
  }

  // The center of the element, waiting for it to appear as a user would.
  async point(spec, { index = 0, timeoutMs = 20_000 } = {}) {
    await this.wait(spec, { timeoutMs })
    const found = await this.find(spec)
    if (!found[index]) throw missing(`${this.kind}: no visible element for ${JSON.stringify(spec)}`, spec)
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
    await this.pause(this.pointed ? 60 : 400)
    this.pointed = true
    await send("mousePressed", button === "right" ? 2 : 1)
    await this.pause(40)
    await send("mouseReleased", 0)
    return point
  }

  // A hand does not wait for the page: Chrome answers an input when the page has handled it, and a slow page would
  // otherwise get a slower hand. A page that is gone fails its answers before the last step, so each is caught at once.
  async paced(steps, ms, send) {
    if (this.going) {
      for (let step = 1; step <= steps; step += 1) { await send(step); await this.pause(ms / steps) }
      return
    }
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
      const pause = this.going ? undefined : wait(100)
      await this.page.client.send("Input.dispatchMouseEvent", { type: "mouseWheel", ...point, deltaX: x / steps, deltaY: y / steps })
      if (this.going) { await this.pause(100); continue }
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
    await this.pause(this.pointed ? 60 : 400)
    this.pointed = true
    await send("mousePressed", 0, 1)
    await this.pause(40)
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
    if (!found) throw missing(`${this.kind}: no visible element for ${JSON.stringify(spec)}`, spec)
    const point = { x: found.x + found.w - fromRight, y: found.y + found.h / 2 }
    await this.page.mouse("mouseMoved", point)
    await this.page.mouse("mousePressed", point, { button: "left", buttons: 1, clickCount: 1 })
    await this.pause(40)
    await this.page.mouse("mouseReleased", point, { button: "left", buttons: 0, clickCount: 1 })
    await this.pause(250)
    return point
  }

  async press(key, modifiers = []) {
    let mask = modifiers.reduce((sum, name) => sum | MODIFIERS[name], 0)
    const known = KEYS[key]
    const isChar = !known && key.length === 1
    let code = known?.code ?? (isChar ? (/[a-z]/i.test(key) ? `Key${key.toUpperCase()}` : `Digit${key}`) : key)
    let keyCode = known?.keyCode ?? (isChar ? key.toUpperCase().charCodeAt(0) : 0)
    if (isChar && SIGNS[key]) [code, keyCode] = SIGNS[key]
    if (isChar && SHIFTED[key]) {
      [code, keyCode] = SHIFTED[key]
      mask |= MODIFIERS.shift
    }
    const base = { key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode, modifiers: mask }
    const plain = !(mask & (MODIFIERS.meta | MODIFIERS.ctrl | MODIFIERS.alt))
    // Without its character, Return neither clicks a focused button nor makes a new line in a field of the browser.
    const text = plain && isChar ? key : plain && key === "Enter" ? "\r" : known?.code === "Space" ? " " : undefined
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

  async settle() { return this.going ? this.pause(600) : this.page.settle() }

  /** Until the page has something to press and its words and controls stay the same for `quiet` ms, at most `limit` ms after that.
   * A clock on the page never stops. */
  async still({ quiet = 500, limit = 3000 } = {}) {
    let last, left, same = 0
    for (const first = this.patience(20_000); first(); await this.pause(250)) {
      // While an app opens, it can load its page once more and take the question with it.
      const here = await this.here().catch(() => undefined), now = JSON.stringify(here)
      if (here?.page.controls.length || here?.open?.controls.length) left ??= this.patience(limit)
      same = here && now === last ? same + 250 : 0
      if (left && (same >= quiet || !left())) return
      last = now
    }
  }

  async shot(file) { await this.page.screenshot(file) }

  here(spec) { return inTime(this.evaluate(`window.__kit.here(${JSON.stringify(spec ?? {})})`), "reading the screen", 5000) }
  texts() { return this.evaluate("window.__kit.texts()") }
  controls() { return this.evaluate("window.__kit.controls()") }
}

export const launch = async ({ touch = false } = {}) => {
  // Chrome takes a free port itself and writes it down. One reserved before could go to another Chrome first, and two plays then
  // shared a browser until the first of them closed it.
  let port
  const profile = resolveProfileDir(undefined, "nsh-loop")
  const child = launchChrome({ chrome: resolveChrome(process.env.CHROME_BINARY), profileDir: profile.dir, port: 0, headless: true, extraArgs: ["--window-size=1454,841", "--hide-scrollbars", `--lang=${LOCALE}`, ...(touch ? [] : [MOUSE])] })
  profile.removeAfter(child)
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    try {
      port = Number(readFileSync(join(profile.dir, "DevToolsActivePort"), "utf8").split("\n")[0])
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
