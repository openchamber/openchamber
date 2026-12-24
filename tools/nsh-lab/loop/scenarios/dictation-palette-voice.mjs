// Dictating into the composer by button and by key, commands found in the palette, and an answer read aloud.
const FIELD = { react: { sel: ".cm-content" }, nsh: { sel: "textarea, [data-testid=composer-input], [role=textbox][contenteditable], [contenteditable=plaintext-only]" } }
const SAID = "add a test for the retry"
// A microphone that hums, a speech server that always hears the same words, and a voice that never finishes.
const HARDWARE = `(() => {
  for (const [key, value] of [["showMessageTTSButtons", "true"], ["voiceProvider", "browser"], ["dictationEnabled", "true"]]) localStorage.setItem(key, value)
  const heard = window.top.__voice ??= { spoken: [], cancelled: 0 }
  MediaDevices.prototype.getUserMedia = async () => {
    const context = new AudioContext(), tone = context.createOscillator(), out = context.createMediaStreamDestination()
    tone.connect(out); tone.start(); void context.resume()
    return out.stream
  }
  const Real = window.WebSocket
  class Ears extends EventTarget {
    readyState = 0
    constructor() { super(); setTimeout(() => { this.readyState = 1; this.emit("open", new Event("open")); this.answer({ type: "ready" }) }, 20) }
    emit(name, event) { this["on" + name]?.(event); this.dispatchEvent(event) }
    answer(message) { setTimeout(() => this.emit("message", new MessageEvent("message", { data: JSON.stringify(message) })), 5) }
    send(data) {
      const { type, dictationId, seq } = JSON.parse(data)
      if (type === "start") this.answer({ type: "ack", dictationId, ackSeq: -1 })
      if (type === "chunk") this.answer({ type: "ack", dictationId, ackSeq: seq })
      if (type === "finish") this.answer({ type: "final", dictationId, text: ${JSON.stringify(SAID)} })
    }
    close() { this.readyState = 3; this.emit("close", new CloseEvent("close")) }
  }
  window.WebSocket = new Proxy(Real, { construct: (target, args) => String(args[0]).includes("/api/dictation/ws") ? new Ears() : new target(...args) })
  Object.defineProperty(SpeechSynthesisUtterance.prototype, "voice", { configurable: true, get: () => null, set: () => undefined })
  const synth = SpeechSynthesis.prototype
  synth.speak = (utterance) => { heard.spoken.push(utterance.text); utterance.onstart?.(new Event("start")) }
  synth.cancel = () => { heard.cancelled += 1 }
  synth.getVoices = () => [{ name: "Test", lang: "en-US", default: true, localService: true, voiceURI: "test" }]
})()`

const ready = async (side, state, wait) => {
  await side.page.client.send("Page.addScriptToEvaluateOnNewDocument", { source: HARDWARE })
  await side.open(state, `?session=${state.sessions.main}`)
  await side.waitText("пауза між повторами", { timeoutMs: 30_000 }); await wait(1500)
}
const shown = async (side, label) => (await side.find({ label })).length > 0

export const scenarios = [{
  name: "dictate", run: async (side, { kind, note, shot, state, wait }) => {
    await ready(side, state, wait)
    const field = FIELD[kind === "react" ? "react" : "nsh"]
    const text = () => side.evaluate(`(()=>{const e=window.__kit.find(${JSON.stringify(field)}).at(-1);const v=e?.cmView?.view??e?.cmTile?.view;return v?v.state.doc.toString():(e?.value??e?.innerText??"").replace(/\\u200b/g,"")})()`)
    const written = async () => { for (let i = 0; i < 30 && !await text(); i++) await wait(100); return text() }
    const clear = async () => { await side.press("a", ["ctrl"]); await side.press("Backspace"); await wait(300) }
    await side.click({ label: "Start dictation" }); await wait(1600)
    note("listening", (await side.texts()).some(({ text: line }) => line?.includes("Listening")))
    note("page errors", [...side.exceptions, ...side.errors])
    await shot("listening")
    await side.click({ label: "Insert transcript" })
    note("inserted by button", await written()); await wait(300)
    await shot("inserted")
    await clear()
    await side.click({ label: "Start dictation" }); await wait(1600)
    const { x, y } = await side.point({ label: "Insert transcript" })
    const mouse = (type) => side.page.client.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: 1 })
    await mouse("mousePressed"); await wait(1300); await mouse("mouseReleased")
    note("a press held while the seconds count inserts too", await written()); await wait(300)
    await clear()
    await side.press("v", ["ctrl", "alt"]); await wait(1600)
    note("the key starts it", await shown(side, "Discard dictation"))
    await side.press("v", ["ctrl", "alt"])
    note("the key ends it", await written()); await wait(300)
    await clear()
    await side.press("v", ["ctrl", "alt"]); await wait(1600)
    await side.press("Enter")
    note("Enter ends it", await written()); await wait(300)
    await clear()
    await side.press("v", ["ctrl", "alt"]); await wait(1600)
    await side.press("Escape"); await wait(800)
    note("Escape drops it", [await shown(side, "Discard dictation"), await text()])
  },
}, {
  name: "dictate and leave", run: async (side, { kind, note, shot, state, wait }) => {
    await ready(side, state, wait)
    const field = FIELD[kind === "react" ? "react" : "nsh"]
    const text = () => side.evaluate(`(()=>{const e=window.__kit.find(${JSON.stringify(field)}).at(-1);const v=e?.cmView?.view??e?.cmTile?.view;return v?v.state.doc.toString():(e?.value??e?.innerText??"").replace(/\\u200b/g,"")})()`)
    await side.press("v", ["ctrl", "alt"]); await wait(1600)
    await side.click({ contains: "Розібратися, чому" }); await wait(2500)
    note("still recording in the other chat", await shown(side, "Discard dictation"))
    await shot("other chat")
    await side.press("Enter"); await wait(1500)
    note("the other chat's field", await text())
    note("told where the words are", (await side.texts()).some(({ text: line }) => line === "Dictation saved as a draft in the session where you started it"))
    await side.click({ contains: "Повтор запиту" }); await wait(2500)
    note("the first chat's field", await text())
  },
}, {
  name: "palette", run: async (side, { note, shot, state, wait }) => {
    await ready(side, state, wait)
    const inPalette = ({ box }) => box.y > 140 && box.y < 260 && box.x > 367 && box.x < 1087
    const page = async () => (await side.texts()).filter(({ box }) => box.y > 100 && box.y < 300).map(({ text }) => text?.trim())
    await side.press("p", ["ctrl"]); await side.wait({ text: "Commands" }); await wait(500); await side.press("Escape"); await wait(500)
    const found = {}
    for (const query of ["collapse", "expand", "reload", "cycle", "parallel", "goal", "actions"]) {
      await side.press("p", ["ctrl"]); await wait(700)
      await side.type(query); await wait(900)
      await side.wait({ text: "Commands" })
      found[query] = (await side.texts()).filter(inPalette)
        .sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x).map(({ text }) => text?.trim())
      if (query === "parallel") await shot(query)
      await side.press("Escape"); await wait(500)
    }
    const under = new Set(await page())
    for (const [query, rows] of Object.entries(found)) note(query, rows.filter((text) => !under.has(text)))
    const listed = async () => (await side.find({ contains: "Чернетки відповідей" })).length > 0
    const before = await listed()
    await side.press("p", ["ctrl"]); await wait(700)
    await side.type("collapse all"); await wait(900); await side.press("Enter"); await wait(1200)
    note("collapse all hides the project's chats", [before, await listed()])
  },
}, {
  name: "read aloud", run: async (side, { note, shot, state, wait }) => {
    await ready(side, state, wait)
    await side.hover({ contains: "пауза між повторами" }); await wait(500)
    await side.click({ label: "More actions" }); await wait(700)
    await shot("menu")
    await side.click({ text: "Read aloud" }); await wait(1200)
    note("spoken", await side.evaluate("window.__voice.spoken"))
    await side.hover({ contains: "пауза між повторами" }); await wait(500)
    note("stop is offered", await shown(side, "Stop speaking"))
    await shot("reading")
    await side.click({ label: "Stop speaking" }); await wait(500)
    note("stopped", !await shown(side, "Stop speaking"))
  },
}]
