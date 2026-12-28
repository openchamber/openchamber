// A drag or a click on a panel edge leaves the keyboard in the message field: the letters typed after it join the ones before.
const FIELD = { react: ".cm-content", nsh: "[role=textbox][contenteditable], [contenteditable=plaintext-only]" }
const TEXT = `(() => { let e = document.activeElement; while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement; return (e?.value ?? e?.textContent ?? "").trim() })()`
const RIGHT = `(() => { const all = (r) => [...r.querySelectorAll("*")].flatMap((e) => [e, ...(e.shadowRoot ? all(e.shadowRoot) : [])]); const at = all(document).filter((e) => getComputedStyle(e).cursor === "col-resize").map((e) => e.getBoundingClientRect()).filter((r) => r.x > innerWidth / 2 && r.width > 0 && r.width < 20 && r.height > 200)[0]; return at && { x: at.x + at.width / 2, y: at.y + at.height / 2 } })()`

export const scenarios = [{
  name: "typing goes on after an edge",
  run: async (side, { note, wait, kind }) => {
    await side.waitText("Issues and PRs", { timeoutMs: 30_000 }); await wait(6000)
    const git = (await side.find({ labelPrefix: "Git" })).sort((a, b) => b.x - a.x)[0]
    await side.click({ x: git.cx, y: git.cy }); await wait(3000)
    await side.click({ sel: FIELD[kind === "react" ? "react" : "nsh"] }); await wait(300)
    let typed = ""
    const type = async (letter, name) => {
      await side.type(letter); await wait(300)
      typed += letter
      const has = await side.evaluate(TEXT)
      note(name, has)
      if (has !== typed) throw Error(`${name}: the keyboard is in a field with ${JSON.stringify(has)}, not ${JSON.stringify(typed)}`)
    }
    await type("a", "before")
    const edges = [["left", async () => (await side.find({ label: "Resize left panel" }))[0]], ["right", async () => { const at = await side.evaluate(RIGHT); return at && { cx: at.x, cy: at.y } }]]
    for (const [name, find] of edges) {
      const at = await find()
      if (!at) throw Error(`no ${name} edge`)
      await side.drag({ x: at.cx, y: at.cy }, { x: 40 }); await wait(500)
      await type("b", `after a drag of the ${name} edge`)
      const now = await find()
      note(`the ${name} edge moved`, Math.abs(now.cx - at.cx) > 20)
      await side.click({ x: now.cx, y: now.cy }); await wait(300)
      await type("c", `after a click on the ${name} edge`)
    }
  },
}]
