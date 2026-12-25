// Recalling prompts with the arrows, formatted text pasted into the composer, and line breaks typed fast.
const FIELD = { react: { sel: ".cm-content" }, nsh: { sel: "textarea, [data-testid=composer-input], [role=textbox][contenteditable], [contenteditable=plaintext-only]" } }
export const scenarios = [{ name: "recall" }, {
  // NSH reads the prompts apart from the chat; React has them with it. An Up in between must not be lost.
  name: "recall early", setup: ({ net }) => net.fault({ match: "limit=200&order=desc", delay: 6000 }),
}, { name: "paste" }, { name: "breaks" }].map(({ name, setup }) => ({ name, setup, run: async (side, { note, wait, kind, shot }) => {
  const field = FIELD[kind === "react" ? "react" : "nsh"]
  const text = () => side.evaluate(`(()=>{const e=window.__kit.find(${JSON.stringify(field)}).at(-1);const v=e?.cmView?.view??e?.cmTile?.view;return v?v.state.doc.toString():(e?.value??e?.innerText??"").replace(/\\u200b/g,"")})()`)
  const arrived = async () => { for (let i = 0; i < 80 && !await text(); i++) await wait(100) }
  const focus = async () => {
    const at = (await side.find(field)).at(-1)
    await side.click({ x: at.x + 60, y: at.y + 10 })
    await wait(300)
  }
  const clear = async () => { await side.press("a", ["ctrl"]); await side.press("Backspace"); await wait(200) }
  await side.wait(field, { timeoutMs: 30_000 })
  await side.waitText("пауза між повторами", { timeoutMs: 30_000 })
  await focus()
  if (name === "breaks") {
    // As from a busy page: every key is there before a timer of the first break can run.
    await side.evaluate(`(async()=>{let a=document.activeElement;while(a?.shadowRoot?.activeElement)a=a.shadowRoot.activeElement;for(const key of ["a","","b","","c","","d"]){if(key)document.execCommand("insertText",false,key);else a.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",code:"Enter",keyCode:13,shiftKey:true,bubbles:true,cancelable:true,composed:true}));for(let i=0;i<20;i++)await 0}})()`)
    await wait(600); note("breaks between letters", await text()); return
  }
  if (name === "recall early") { await side.press("ArrowUp"); await arrived(); note("up at once", await text()); return }
  if (name === "recall") {
    for (const [label, key] of [["up", "ArrowUp"], ["up again", "ArrowUp"], ["down", "ArrowDown"], ["down to empty", "ArrowDown"]]) { await side.press(key); if (label === "up") await arrived(); await wait(300); note(label, await text()) }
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
