// Phone: the first tap on the closed composer, lines made with Return, a file picked from the mention list, and what is sent.
const FIELD = `(() => { let a = document.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement; if (!a?.matches("textarea, [contenteditable]")) return null
  const view = a.cmView?.view ?? a.cmTile?.view; return { text: view ? view.state.doc.toString() : a.value ?? a.innerText, height: Math.round(a.getBoundingClientRect().height) } })()`
// A real Return carries its character. Without it a plain text field of the browser makes no new line.
const enter = async (side) => {
  const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 }
  await side.page.client.send("Input.dispatchKeyEvent", { type: "keyDown", ...key, text: "\r" })
  await side.page.client.send("Input.dispatchKeyEvent", { type: "keyUp", ...key })
}
const sentTo = async (state) => {
  const answer = await fetch(`http://127.0.0.1:${state.server}/api/session/${state.sessions.main}/message?limit=200`, { headers: { "x-opencode-directory": encodeURIComponent(state.project) } })
  if (!answer.ok) throw Error(`messages: ${answer.status}`)
  const last = (await answer.json()).data.filter(({ type }) => type === "user").sort((a, b) => (a.id < b.id ? -1 : 1)).at(-1)
  return [last.text, (last.files ?? []).map(({ name }) => name)]
}
const run = async (side, { note, shot, state, wait }) => {
  await side.waitText("Plan, build, or ask", { timeoutMs: 45_000 }); await wait(4000)
  const { box } = (await side.texts()).filter(({ text }) => text.startsWith("Plan, build")).at(-1)
  await side.click({ x: box.x + 20, y: box.y + 6 }); await wait(1200)
  const first = await side.evaluate(FIELD); note("the first tap opens the field", first); await shot("tapped")
  if (!first) { await side.click({ x: box.x + 20, y: box.y + 6 }); await wait(1200) }
  await side.type("one"); await enter(side); await side.type("two"); await wait(400); note("two lines", await side.evaluate(FIELD)); await shot("two lines")
  for (let line = 0; line < 9; line++) { await enter(side); await side.type(`l${line}`) }
  await wait(500); note("eleven lines", await side.evaluate(FIELD)); await shot("eleven lines")
  await side.press("a", ["ctrl"]); await side.press("Backspace"); await wait(300)
  await side.type("hi @src/api/ret"); await wait(1500); await shot("mention"); await enter(side); await wait(600)
  note("picked", await side.evaluate(FIELD)); await shot("picked")
  await side.click({ label: "Send message" }); await wait(5000); note("sent", await sentTo(state)); await shot("sent")
}
export const scenarios = [{ name: "typing", touch: true, width: 390, height: 844, run }]
