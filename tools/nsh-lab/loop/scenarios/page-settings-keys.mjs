// Settings drawn by the page layer, by keyboard only: Return opens a section from the list, Tab goes through its controls,
// and each stop is noted as a screen reader names it (role, name, state). LOOP_PAGE_DOM=none plays the engine's own drawing.
const SURFACES = globalThis.process?.env?.LOOP_PAGE_DOM ?? "settings"
const FOCUS = `(() => { let node = document.activeElement; while (node?.shadowRoot?.activeElement) node = node.shadowRoot.activeElement; return node })()`
const STATES = ["checked", "expanded", "disabled", "pressed", "selected", "level"]

const stop = async (side) => {
  const { result } = await side.page.client.send("Runtime.evaluate", { expression: FOCUS })
  if (!result.objectId) return "nothing"
  const { nodes } = await side.page.client.send("Accessibility.getPartialAXTree", { objectId: result.objectId, fetchRelatives: false })
  const [node] = nodes
  if (!node || node.ignored) return "nothing"
  const states = (node.properties ?? []).filter(({ name, value }) => STATES.includes(name) && value.value !== false && value.value !== "false").map(({ name, value }) => `${name}=${value.value}`)
  return [node.role?.value, node.name?.value, ...states].join(" | ")
}

// The browser presses its own buttons on Return only when the key brings its character.
const enter = async (side) => {
  const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 }
  await side.page.client.send("Input.dispatchKeyEvent", { type: "keyDown", ...key, text: "\r" })
  await side.page.client.send("Input.dispatchKeyEvent", { type: "keyUp", ...key })
}

const walk = (section, steps = 16) => ({ name: section.toLowerCase(), query: ({ sessions }) => `?session=${sessions.main}&settings=general&page-dom=${SURFACES}`, run: async (side, { note, shot, wait }) => {
  await side.waitText("Running work", { timeoutMs: 30_000 }); await side.still()
  await side.click({ sel: "input[placeholder='Search settings']" }); await wait(300)
  let reached = ""
  for (let i = 0; i < 40 && !reached.includes(`| ${section}`); i++) { await side.press("Tab"); await wait(40); reached = await stop(side) }
  note("the section in the list", reached)
  await enter(side); await wait(1500); await side.still()
  for (let i = 0; i < 40; i++) { const now = await stop(side); if (now.includes("| Skills catalog")) break; await side.press("Tab"); await wait(40) }
  const stops = []
  for (let i = 0; i < steps; i++) { await side.press("Tab"); await wait(60); stops.push(await stop(side)) }
  stops.forEach((each, i) => note(`stop ${i + 1}`, each))
  await side.press("Tab", ["shift"]); await wait(60)
  note("one back", await stop(side))
  await shot("walked")
} })

export const scenarios = ["General", "Appearance", "Chat", "Notifications", "Sessions", "Shortcuts", "Git", "Behavior"].map((section) => walk(section))
