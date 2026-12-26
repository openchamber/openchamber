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

const SEARCH = { sel: "input[placeholder='Search settings']" }
const SECTIONS = ["General", "Appearance", "Chat", "Notifications", "Sessions", "Routing", "Shortcuts", "Voice", "Integrations", "Extensions", "Usage", "About",
  "Projects", "Machines", "External tunnel", "Git", "Providers", "Web search", "Agents", "Behavior", "Commands", "MCP", "Plugins", "Magic prompts", "Snippets", "Skills", "Skills catalog"]
const STOPS = 16

const walk = async (side, section, { note, shot, wait }) => {
  await side.click(SEARCH); await wait(300)
  let reached = ""
  for (let i = 0; i < 40 && !reached.replace(/ ?beta$/, "").endsWith(`| ${section}`); i++) { await side.press("Tab"); await wait(40); reached = await stop(side) }
  note(`${section}: in the list`, reached)
  await enter(side); await wait(1500); await side.still()
  // The page's own controls come after the last row of the list.
  for (let i = 0; i < 40; i++) { const now = await stop(side); if (now.includes("| Skills catalog")) break; await side.press("Tab"); await wait(40) }
  const stops = []
  for (let i = 0; i < STOPS; i++) { await side.press("Tab"); await wait(60); stops.push(await stop(side)) }
  stops.forEach((each, i) => note(`${section}: stop ${i + 1}`, each))
  await side.press("Tab", ["shift"]); await wait(60)
  note(`${section}: one back`, await stop(side))
  await shot(section.replace(/\W+/g, "-").toLowerCase())
}

const part = (from, to) => ({ name: `keys ${SECTIONS[from]} to ${SECTIONS[to - 1]}`, height: 1000, query: ({ sessions }) => `?session=${sessions.main}&settings=general&page-dom=${SURFACES}`, run: async (side, tools) => {
  await side.waitText("Running work", { timeoutMs: 30_000 }); await side.still()
  for (const section of SECTIONS.slice(from, to)) await walk(side, section, tools)
} })

export const scenarios = [[0, 7], [7, 14], [14, 21], [21, 27]].map(([from, to]) => part(from, to))
