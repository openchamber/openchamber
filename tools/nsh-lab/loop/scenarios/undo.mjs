// Undo and redo: the text and the caret after every step, in the composer and in a comment on the chat.
const FIELD = { react: { sel: ".cm-content" }, nsh: { sel: "[data-testid=composer-input], [role=textbox][contenteditable], [contenteditable=plaintext-only]" } }
const ACTIVE = `let a=document.activeElement;while(a?.shadowRoot?.activeElement)a=a.shadowRoot.activeElement;`
const read = (side) => side.evaluate(`(()=>{${ACTIVE}const v=a?.cmView?.view??a?.cmTile?.view;return v?[v.state.doc.toString(),v.state.selection.main.from,v.state.selection.main.to]:[a?.value,a?.selectionStart,a?.selectionEnd]})()`)
const undo = (side) => side.press("z", ["ctrl"])
const redo = (side) => side.press("Z", ["ctrl", "shift"])

// Back to the empty field and forward again, twice: a redo that repeats text shows in the first round, one that lost its way in the second.
const walk = async (side, name, { note, wait, limit = 30 }) => {
  const made = await read(side), back = [], forth = [], again = []
  while (back.length < limit) { await undo(side); await wait(200); back.push(await read(side)); if (back.at(-1)[0] === "") break }
  for (let step = 0; step <= back.length; step++) { await redo(side); await wait(200); forth.push(await read(side)) }
  for (let step = 0; step < back.length; step++) { await undo(side); await wait(200) }
  for (let step = 0; step < back.length; step++) { await redo(side); await wait(200); again.push(await read(side)) }
  const texts = (states) => states.map(([text]) => text), carets = (states) => states.map(([, ...at]) => at)
  note(`${name}: made`, made)
  note(`${name}: undo`, texts(back)); note(`${name}: redo`, texts(forth)); note(`${name}: redo again`, texts(again))
  note(`${name}: carets of undo`, carets(back)); note(`${name}: carets of redo`, carets(forth))
}

const CASES = {
  plain: async ({ type, pause }) => { await type("abc"); await pause(); await type(" def") },
  bold: ({ type }) => type("one **two** three"),
  code: ({ type }) => type("one `two` three"),
  mention: async ({ type, side, wait, pause }) => { await type("see @expl"); await wait(1200); await side.press("Enter"); await pause(); await type("now") },
  "pasted block": async ({ type, paste, pause }) => { await type("see "); await pause(); await paste("- one\n- **two**\n\n`three`"); await pause(); await type(" end") },
  lines: async ({ type, side, pause }) => { await type("**first**"); await side.press("Enter", ["shift"]); await type("second"); await pause(); await side.press("Enter", ["shift"]); await type("third") },
  deleted: async ({ type, side, pause }) => { await type("**a** bcd"); await pause(); await side.press("Backspace"); await side.press("Backspace") },
  "caret moved": async ({ type, side }) => { await type("**a** bd"); await side.press("ArrowLeft"); await type("c") },
  replaced: async ({ type, side }) => { await type("**a** b"); await side.press("a", ["ctrl"]); await type("z") },
  composition: async ({ type, pause, compose }) => { await type("**a** "); await pause(); await compose(["に", "にほ", "にほん"], "日本") },
}

export const scenarios = [{ name: "composer", run: async (side, { note, wait, kind, shot }) => {
  const field = FIELD[kind === "react" ? "react" : "nsh"]
  await side.wait(field, { timeoutMs: 30_000 })
  await side.waitText("пауза між повторами", { timeoutMs: 30_000 })
  const at = (await side.find(field)).at(-1)
  await side.click({ x: at.x + 60, y: at.y + 10 }); await wait(300)
  // Longer than the half second within which edits are one step.
  const pause = () => wait(900)
  const paste = (text) => side.evaluate(`(()=>{const d=new DataTransfer();d.setData("text/plain",${JSON.stringify(text)});${ACTIVE}a.dispatchEvent(new ClipboardEvent("paste",{clipboardData:d,bubbles:true,cancelable:true,composed:true}))})()`)
  const compose = async (steps, text) => {
    for (const step of steps) await side.page.client.send("Input.imeSetComposition", { text: step, selectionStart: step.length, selectionEnd: step.length })
    await side.page.client.send("Input.insertText", { text })
  }
  for (const [name, act] of Object.entries(CASES)) {
    await act({ side, wait, pause, paste, compose, type: (text) => side.type(text) })
    await pause()
    await walk(side, name, { note, wait })
    if (name === "mention") await shot(name)
    await side.press("a", ["ctrl"]); await side.press("Backspace"); await pause()
  }
} }, { name: "comment", run: async (side, { note, wait, shot }) => {
  await side.waitText("пауза між повторами", { timeoutMs: 30_000 }); await wait(1500)
  const line = (await side.find({ contains: "пауза між повторами" })).at(-1)
  await side.drag({ x: line.x + 4, y: line.y + 8 }, { x: 120 }); await wait(1200)
  await side.click({ text: "Comment" }); await wait(800)
  note("the comment has the focus", await side.evaluate(`(()=>{${ACTIVE}return a.getBoundingClientRect().top<600})()`))
  for (const name of ["bold", "lines"]) {
    await CASES[name]({ side, wait, type: (text) => side.type(text), pause: () => wait(900) }); await wait(900)
    await walk(side, name, { note, wait })
    if (name === "bold") await shot(name)
    await side.press("a", ["ctrl"]); await side.press("Backspace"); await wait(900)
  }
} }]
