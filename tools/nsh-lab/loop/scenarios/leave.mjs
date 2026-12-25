// Leaving a Settings section: no part of the old page may be made again just before it goes.
const watch = (heading, edge, layered) => `(() => {
  let at = document.elementFromPoint(${heading.x}, ${heading.y})
  while (at?.shadowRoot) { const inner = at.shadowRoot.elementFromPoint(${heading.x}, ${heading.y}); if (!inner || inner === at) break; at = inner }
  const above = new Set(), old = new Set(), observers = []
  let page = at
  for (let element = at; element; element = element.parentElement ?? element.getRootNode().host) { above.add(element); if (element.getBoundingClientRect().left >= ${edge}) page = element }
  if (${layered}) {
    const layers = [...above].filter((element) => { const style = getComputedStyle(element); return element !== page && element.getBoundingClientRect().left >= ${edge} && style.position === "absolute" && style.inset === "0px" })
    if (!layers.length) return 0
    page = layers.at(-1); above.clear()
  }
  window.__made = 0
  const observe = (root) => { const observer = new MutationObserver((list) => {
    for (const { target, addedNodes } of list) if (old.has(target) && !above.has(target)) for (const node of addedNodes) if (node.nodeType === 1) window.__made += 1 + node.querySelectorAll("*").length
  }); observer.observe(root, { subtree: true, childList: true }); observers.push(observer) }
  old.add(page)
  const collect = (root) => { observe(root); for (const element of root.querySelectorAll("*")) { old.add(element); if (element.shadowRoot) { old.add(element.shadowRoot); collect(element.shadowRoot) } } }
  collect(page)
  return old.size })()`

export const scenarios = [{ name: "leave", height: 1500, run: async (side, { wait, note, kind }) => {
  await side.waitText("Issues and PRs", { timeoutMs: 60_000 })
  await side.click({ label: "Settings" })
  const search = { sel: "input[placeholder='Search settings']" }
  await side.wait(search); await wait(1500)
  const [field] = await side.find(search), right = field.x + field.w + 14
  const open = async (name) => {
    const row = (await side.texts()).find(({ text, box }) => text === name && box.x > field.x && box.x < right - 40 && box.y > field.y + 30)
    if (!row) throw Error(`no section ${name}`)
    await side.click({ x: Math.round(row.box.x + 10), y: Math.round(row.box.y + row.box.h / 2) })
  }
  for (const name of ["Sessions", "Routing", "Git", "Projects"]) {
    await open(name); await wait(2500)
    const [first] = (await side.texts()).filter(({ text, box }) => text && box.x > right && box.x < right + 700 && box.y > field.y - 20 && box.h > 0).sort((a, b) => a.box.y - b.box.y)
    const size = await side.evaluate(watch({ x: Math.round(first.box.x + 4), y: Math.round(first.box.y + first.box.h / 2) }, right - 20, kind === "nsh"))
    if (size < 20) throw Error(`only ${size} elements watched on ${name}, from "${first.text}"`)
    console.log(`${name}: ${size} elements watched, from "${first.text}"`)
    await open("Notifications"); await wait(1200)
    note(`elements made again while leaving ${name}`, await side.evaluate("window.__made"))
  }
} }]
