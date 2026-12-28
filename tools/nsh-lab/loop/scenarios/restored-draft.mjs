// A draft kept in a chat, after the page is opened again: the caret is after its text, so typing goes on from there.
const FIELD = { react: { sel: ".cm-content" }, nsh: { sel: "textarea, [data-testid=composer-input], [role=textbox][contenteditable], [contenteditable=plaintext-only]" } }
const KEPT = "Kept words"
export const scenarios = [{ name: "a restored draft", query: ({ state }) => `?session=${state.sessions.main}`, run: async (side, { note, wait, kind, state }) => {
  const field = FIELD[kind === "react" ? "react" : "nsh"]
  const text = () => side.evaluate(`(()=>{const e=window.__kit.find(${JSON.stringify(field)}).at(-1);const v=e?.cmView?.view??e?.cmTile?.view;return v?v.state.doc.toString():(e?.value??e?.innerText??"").replace(/\\u200b/g,"")})()`)
  const ready = async (shown) => {
    await side.wait(field, { timeoutMs: 60_000 })
    await side.waitText("пауза між повторами", { timeoutMs: 60_000 })
    for (let i = 0; i < 100 && await text() !== shown; i++) await wait(100)
    await wait(1000)
  }
  await ready("")
  const at = (await side.find(field)).at(-1)
  await side.click({ x: at.x + 60, y: at.y + 10 })
  await wait(300)
  await side.type(KEPT)
  await wait(2000)
  await side.open(state, `?session=${state.sessions.main}`)
  await ready(KEPT)
  note("the draft is back", await text())
  await side.type(" more")
  await wait(500)
  note("after typing", await text())
} }]
