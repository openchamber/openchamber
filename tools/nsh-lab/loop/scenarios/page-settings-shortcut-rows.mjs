// Shortcuts drawn by the page layer: the rows are copies of one sample, so each must keep its own words, state, presses and focus. LOOP_PAGE_DOM=none plays the engine's own drawing.
const SURFACES = globalThis.process?.env?.LOOP_PAGE_DOM ?? "settings"
const FOCUS = `(() => { let node = document.activeElement; while (node?.shadowRoot?.activeElement) node = node.shadowRoot.activeElement; return node })()`

const focused = async (side) => {
  const { result } = await side.page.client.send("Runtime.evaluate", { expression: FOCUS })
  if (!result.objectId) return "nothing"
  const { nodes: [node] } = await side.page.client.send("Accessibility.getPartialAXTree", { objectId: result.objectId, fetchRelatives: false })
  return !node || node.ignored ? "nothing" : `${node.role?.value} | ${node.name?.value}`
}
const enter = async (side) => {
  const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 }
  await side.page.client.send("Input.dispatchKeyEvent", { type: "keyDown", ...key, text: "\r" })
  await side.page.client.send("Input.dispatchKeyEvent", { type: "keyUp", ...key })
}
const middle = ({ x, y, w, h }) => ({ x: Math.round(x + w / 2), y: Math.round(y + h / 2) })

export const scenarios = [{ name: "shortcut rows", height: 1000, query: ({ sessions }) => `?session=${sessions.main}&settings=shortcuts&page-dom=${SURFACES}`, run: async (side, { note, shot, wait }) => {
  await side.waitText("Session controls", { timeoutMs: 30_000 }); await wait(1500); await side.still()
  const lines = async () => {
    const texts = await side.texts()
    const left = texts.find(({ text }) => text === "Session controls").box.x
    return texts.filter(({ text }) => text === "Edit").map(({ box }) => {
      const beside = texts.filter((each) => Math.abs(each.box.y + each.box.h / 2 - box.y - box.h / 2) < 8).sort((a, b) => a.box.x - b.box.x)
      const at = beside.findIndex((each) => each.text === "Edit" && each.box.x === box.x)
      return [beside.find((each) => Math.abs(each.box.x - left) < 3), beside.slice(0, at).findLast(({ text }) => /^(Ctrl|Alt|Shift|Unassigned|F\d)/.test(text)), beside[at], beside.slice(at).find(({ text }) => /^(Clear|Reset)$/.test(text))].filter(Boolean)
    })
  }
  const words = async (at) => (await lines())[at]?.map(({ text }) => text).join(" / ")
  const press = async (at, name) => {
    const found = (await lines())[at].find(({ text }) => text === name)
    if (!found) throw Error(`row ${at} has no ${name}: ${await words(at)}`)
    await side.click(middle(found.box)); await wait(500)
  }
  const all = await lines()
  note("rows", all.length)
  note("every row", all.map((row) => row.map(({ text }) => text).join(" / ")).join("\n"))
  await shot("open")
  await press(1, "Clear")
  note("cleared", await words(1)); note("the focus after Clear", await focused(side))
  note("the next row", await words(2))
  await shot("cleared")
  await enter(side); await wait(500)
  note("reset by Return", await words(1)); note("the focus after Reset", await focused(side))
  await press(2, "Edit")
  for (let i = 0; i < 50 && !(await side.texts()).some(({ text }) => text === "Cancel"); i++) await wait(100)
  note("the dialog is open", (await side.texts()).some(({ text }) => text === "Cancel"))
  await shot("dialog")
  await side.click(middle((await side.texts()).find(({ text }) => text === "Cancel").box)); await wait(800)
  note("the focus after the dialog", await focused(side)); note("the edited row", await words(2))
  await side.press("Tab"); await wait(100)
  note("the next stop", await focused(side))
  const named = all[4][0].text
  const fields = await side.find({ sel: "input" })
  await side.click(middle(fields.sort((a, b) => b.x - a.x)[0])); await side.type(named); await wait(700)
  note("found", (await lines()).map((row) => row[0].text).join(" / "))
  await shot("found")
  await side.press("Escape"); await wait(700)
  note("rows again", (await lines()).length)
  const [field] = await side.find({ sel: "input[placeholder='Search settings']" })
  await side.click(middle(field)); await side.type("Rename current session"); await wait(900)
  const found = (await side.texts()).find(({ text, box }) => text === "Rename current session" && box.x < field.x + field.w && box.y > field.y + field.h)
  await side.click(middle(found.box)); await wait(500)
  await shot("from-the-list")
  await wait(1800)
  note("the row found from the list is in view", (await lines()).some(([{ text, box }]) => text === "Rename current session" && box.y > 60 && box.y < 940))
  await shot("light-gone")
} }]
