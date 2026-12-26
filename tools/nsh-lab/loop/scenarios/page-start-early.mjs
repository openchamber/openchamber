// What is pressed, clicked and typed while the engine still loads ends as in React: with the page layer's `shell` and `sidebar`
// on, NSH's engine file is held back until the actions are done, then let through.
const DEEP = `const all = (r) => [...r.querySelectorAll("*")].flatMap((e) => [e, ...(e.shadowRoot ? all(e.shadowRoot) : [])]); const shown = (e) => e.getClientRects().length && !e.closest("[inert]") && getComputedStyle(e).visibility !== "hidden"; const name = (e) => (e.getAttribute("aria-label") || e.innerText || "").trim().replace(/\\s+/g, " ").slice(0, 60);`
const STATE = `(() => { ${DEEP} const every = all(document).filter(shown); let at = document.activeElement; while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement
  const editable = (e) => e.matches("input:not([type=checkbox]):not([type=radio]), textarea, [contenteditable=true], [contenteditable=plaintext-only]")
  const text = (e) => (e.value ?? e.innerText).trim()
  return { dialogs: every.filter((e) => /^(alert)?dialog$/.test(e.getAttribute("role") ?? "")).map((e) => name(all(e).find((x) => x.matches("h1, h2, [role=heading]")) ?? e).replace(/^(Commands|Sessions) .*/, "$1").slice(0, 30)), menu: every.filter((e) => /^(menuitem.*|option)$/.test(e.getAttribute("role") ?? "")).map(name).slice(0, 12), typed: every.filter((e) => editable(e) && e.getBoundingClientRect().width > 2).map(text).filter(Boolean), focus: at && editable(at) ? "field: " + text(at) : at ? name(at) : "none", address: location.search.replace(/session=[^&]*/, "session").replace(/&?page-dom=[^&]*/, "").replace("?&", "?").replace(/^\\?$/, "") } })()`
const SIDEBAR = "Integrations catalog"
const early = (name, act, { later, keepsAddress = true, query = (sessions) => `?session=${sessions.main}` } = {}) => ({ name, height: 1000, expectedConsole: () => true, query: ({ sessions }) => { const own = query(sessions); return `${own}${own ? "&" : "?"}page-dom=shell,sidebar` }, run: async (side, tools) => {
  const { note, shot, wait } = tools, { client } = side.page, nsh = side.kind === "nsh" || side.kind === "tip" || side.kind === "before"
  await side.waitText(SIDEBAR, { timeoutMs: 60_000 }); await wait(5000)
  let holding = nsh; const held = []
  client.on("Fetch.requestPaused", ({ request, requestId }) => { if (holding && /\/nsh(\.[0-9a-f]+)?\.wasm/.test(request.url)) held.push(requestId); else void client.send("Fetch.continueRequest", { requestId }).catch(() => {}) })
  if (nsh) await client.send("Fetch.enable", { patterns: [{ urlPattern: "*.wasm*" }] })
  await side.evaluate("window.__old = true"); await client.send("Page.reload")
  for (let i = 0; i < 300; i++) { await wait(100); if (await side.evaluate("!window.__old").catch(() => false) && (await side.texts().catch(() => [])).some(({ text }) => text.includes(SIDEBAR))) break }
  await wait(900)
  if (nsh && !held.length) throw new Error("the engine was not held")
  await act(side, tools)
  await wait(300); await shot("held")
  if (nsh) console.log("HELD", name, JSON.stringify(await side.evaluate(STATE)))
  holding = false; for (const requestId of held.splice(0)) await client.send("Fetch.continueRequest", { requestId }).catch(() => {})
  await wait(6000)
  if (later) await later(side, tools)
  const state = await side.evaluate(STATE); console.log("AFTER", name, side.kind, JSON.stringify(state)); await shot("after")
  for (const key of ["dialogs", "menu", "typed", "focus", ...(keepsAddress ? ["address"] : [])]) note(key, key === "menu" && state.dialogs.some((dialog) => dialog === "Commands" || dialog === "Sessions") ? "the palette's results" : state[key])
  await client.send("Fetch.disable").catch(() => {})
} })
const chord = async (side, wait, key, mods = ["ctrl"]) => { await side.press(key, mods); await wait(120) }
export const scenarios = [
  early("nothing pressed", async () => {}),
  early("settings", async (side, { wait }) => { await chord(side, wait, ",") }),
  early("settings twice", async (side, { wait }) => { await chord(side, wait, ","); await chord(side, wait, ",") }),
  early("palette and a word", async (side, { wait }) => { await chord(side, wait, "p"); await wait(500); await side.type("arch") }),
  early("palette closed again", async (side, { wait }) => { await chord(side, wait, "p"); await wait(500); await side.type("arch"); await side.press("Escape") }),
  early("text", async (side) => { await side.type("hello there") }),
  early("text and Backspace", async (side) => { await side.type("hello there"); await side.press("Backspace"); await side.press("Backspace") }),
  early("text then palette", async (side, { wait }) => { await side.type("hello"); await chord(side, wait, "p"); await wait(500); await side.type("arch") }),
  early("new chat and text", async (side, { wait }) => { await chord(side, wait, "n"); await side.type("first words") }),
  early("new session button and text", async (side, { wait }) => { await side.click({ label: "New session" }); await wait(300); await side.type("first words") }),
  early("text then search", async (side, { wait }) => { await side.type("hello"); await side.click({ label: "Search sessions" }); await wait(300); await side.type("ci") }),
  early("text then display menu", async (side) => { await side.type("hello"); await side.click({ label: "Display mode" }) }),
  early("text then new session", async (side, { wait }) => { await side.type("for the old chat"); await side.click({ label: "New session" }); await wait(300); await side.type("first words") }),
  early("text then new session and back", async (side, { wait }) => { await side.type("for the old chat"); await side.click({ label: "New session" }); await wait(300) }, { later: async (side, { wait }) => { await side.evaluate("history.back()"); await wait(4000) } }),
  // NSH takes a chat that does not exist out of the address, React leaves it there.
  early("text for a missing chat", async (side) => { await side.type("hello there") }, { query: () => "?session=ses_0123456789abcdefghijklmnop", keepsAddress: false }),
  early("first chat from the draft", async () => {}, { query: () => "", later: async (side, { wait }) => { await side.click({ label: "New session" }); await wait(1000); await side.click({ contains: "Лічильник непрочитаних" }); await wait(3000) } }),
  early("palette by a held key", async (side, { wait }) => {
    const base = { key: "p", code: "KeyP", windowsVirtualKeyCode: 80, nativeVirtualKeyCode: 80, modifiers: 2 }
    for (let n = 0; n < 4; n++) { await side.page.client.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...base, autoRepeat: n > 0 }); await wait(60) }
    await side.page.client.send("Input.dispatchKeyEvent", { type: "keyUp", ...base })
  }),
  early("help", async (side, { wait }) => { await chord(side, wait, "k"); await side.press("h") }),
  early("display menu", async (side) => { await side.click({ label: "Display mode" }) }),
  early("customize sections", async (side) => { await side.click({ label: "Customize sections" }) }),
  early("search", async (side, { wait }) => { await side.click({ label: "Search sessions" }); await wait(300); await side.type("ci") }),
  early("add project", async (side) => { await side.click({ label: "Add project" }) }),
  early("settings button", async (side) => { await side.click({ label: "Settings" }) }),
]
