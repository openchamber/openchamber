// Recalling prompts with the arrows, and formatted text pasted into the composer.
const FIELD = { react: { sel: ".cm-content" }, nsh: { sel: "textarea, [data-testid=composer-input], [role=textbox][contenteditable], [contenteditable=plaintext-only]" } }
export const scenarios = [{ name: "recall" }, { name: "paste" }].map(({ name }) => ({ name, run: async (side, { note, wait, kind, shot }) => {
  const field = FIELD[kind === "react" ? "react" : "nsh"]
  const text = () => side.evaluate(`(()=>{const e=window.__kit.find(${JSON.stringify(field)}).at(-1);const v=e?.cmView?.view??e?.cmTile?.view;return v?v.state.doc.toString():(e?.value??e?.innerText??"").replace(/\\u200b/g,"")})()`)
  const focus = async () => { const at = (await side.find(field)).at(-1); const p = { x: at.x + 60, y: at.y + 10 }; await side.page.mouse("mousePressed", p, { button: "left", buttons: 1, clickCount: 1 }); await side.page.mouse("mouseReleased", p, { button: "left", buttons: 0, clickCount: 1 }); await wait(300) }
  const clear = async () => { await side.press("a", ["ctrl"]); await side.press("Backspace"); await wait(200) }
  await side.wait(field, { timeoutMs: 30_000 }); await wait(2000); await focus()
  if (name === "recall") {
    for (const [label, key] of [["up", "ArrowUp"], ["up again", "ArrowUp"], ["down", "ArrowDown"], ["down to empty", "ArrowDown"]]) { await side.press(key); await wait(300); note(label, await text()) }
    await side.type("draft text"); await side.press("ArrowUp"); await wait(300); note("up in a draft", await text()); await side.press("Home"); await side.press("ArrowUp"); await wait(300); note("up at its start", await text())
    return
  }
  const paste = async (label, data) => { await side.evaluate(`(()=>{const d=new DataTransfer();for(const [t,v] of Object.entries(${JSON.stringify(data)}))d.setData(t,v);let a=document.activeElement;while(a?.shadowRoot?.activeElement)a=a.shadowRoot.activeElement;a.dispatchEvent(new ClipboardEvent("paste",{clipboardData:d,bubbles:true,cancelable:true,composed:true}))})()`); await wait(500); note(label, await text()); await clear() }
  await paste("list", { "text/plain": "Plan\nfirst\nsecond", "text/html": "<h2>Plan</h2><ul><li><b>first</b></li><li>second</li></ul>" })
  await paste("link", { "text/plain": "one two", "text/html": '<p><a href="https://example.com/a">one</a> <i>two</i></p>' })
  await paste("code", { "text/plain": "const a = 1;", "text/html": '<div style="font-family: Menlo, monospace; white-space: pre;"><span style="font-weight:bold">const</span> a = 1;</div>' })
  await paste("table", { "text/plain": "a\tb\nc\td", "text/html": "<table><tr><td><b>a</b></td><td>b</td></tr><tr><td>c</td><td>d</td></tr></table>" })
  await paste("plain", { "text/plain": "plain", "text/html": "<p>plain</p>" })
} }))
