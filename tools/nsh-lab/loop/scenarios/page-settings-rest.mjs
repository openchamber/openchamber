// Settings on page DOM: a mouse that rests on a section's row builds nothing, and the press then shows the section.
const WATCH = `(() => {
  const made = window.__restMade = []
  const seen = new WeakSet()
  const observer = new MutationObserver((list) => { for (const { addedNodes } of list) for (const node of addedNodes) if (node.nodeType === 1) { made.push(node.tagName, ...[...node.querySelectorAll("*")].map(({ tagName }) => tagName)); watch(node) } })
  const watch = (root) => {
    for (const element of [root, ...root.querySelectorAll("*")]) if (element.shadowRoot && !seen.has(element)) { seen.add(element); observer.observe(element.shadowRoot, { subtree: true, childList: true }); watch(element.shadowRoot) }
  }
  observer.observe(document.body, { subtree: true, childList: true })
  watch(document.body)
  return true
})()`

export const scenarios = [{
  name: "page-settings-rest",
  height: 1000,
  query: () => "?page-dom=settings",
  run: async (side, { kind, wait, note, shot }) => {
    await side.waitText("Issues and PRs", { timeoutMs: 30_000 })
    await side.click({ label: "Settings" })
    await side.wait({ sel: "input[placeholder='Search settings']" })
    await wait(1500)
    const [field] = await side.find({ sel: "input[placeholder='Search settings']" })
    const row = async (name) => {
      const found = (await side.texts()).find(({ text, box }) => text === name && box.x > field.x && box.x < field.x + field.w && box.y > field.y + 30)
      if (!found) throw Error(`no row ${name}`)
      return { x: Math.round(found.box.x + 10), y: Math.round(found.box.y + found.box.h / 2) }
    }
    await side.click(await row("Notifications"))
    await wait(900)
    if (kind !== "react") {
      const drawn = await side.evaluate(`(() => { const find = (root) => [...root.querySelectorAll("*")].some((element) => element.classList.contains("pg") || (element.shadowRoot && find(element.shadowRoot))); return find(document) })()`)
      if (!drawn) throw new Error("Settings is not page DOM")
    }
    await side.evaluate(WATCH)
    const at = await row("Shortcuts")
    await side.page.mouse("mouseMoved", at)
    await wait(600)
    const made = await side.evaluate("window.__restMade.length")
    console.log(`${kind} elements made while the mouse rested: ${made}`)
    note("built while the mouse rests", made > 20)
    await side.click(at)
    await side.waitText("Session controls")
    await wait(600)
    note("shown after the press", (await side.texts()).some(({ text }) => text === "Session controls"))
    await shot("shortcuts")
  },
}]
