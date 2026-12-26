// Settings drawn by the page layer, by mouse: every checkbox, switch, radio and select of a section is pressed once, and what it says then is noted beside React.
const DEEP = `const all = (r) => [...r.querySelectorAll("*")].flatMap((e) => [e, ...(e.shadowRoot ? all(e.shadowRoot) : [])]);
  const role = (e) => e.getAttribute("role") ?? (e.matches("input[type=checkbox]") ? "checkbox" : "");
  const pane = () => { const f = all(document).find((e) => e.getAttribute("placeholder") === "Search settings").getBoundingClientRect(); return f.x + f.width + 20 };
  const shown = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 };`
const LIST = `(() => { ${DEEP} const edge = pane(); return all(document).filter((e) => /^(checkbox|switch|radio|combobox)$/.test(role(e)) && shown(e) && e.getBoundingClientRect().x > edge && !e.closest("[aria-hidden=true],[inert]")) })()`
const at = (i, read) => `(() => { ${DEEP} const e = ${LIST}[${i}]; return e ? (${read})(e) : null })()`
const PLACE = `(e) => { e.scrollIntoView({ block: "center" }); const b = e.getBoundingClientRect(); return { role: role(e), off: e.getAttribute("aria-disabled") === "true" || e.disabled === true || e.hasAttribute("data-disabled"), x: b.x + b.width / 2, y: b.y + b.height / 2 } }`
const SAYS = `(e) => [role(e), e.getAttribute("aria-checked") ?? "", role(e) === "combobox" ? (e.getAttribute("aria-expanded") + " " + (e.innerText ?? "").trim()) : ""].join(" ").trim()`
const NAME = `(e) => (e.getAttribute("aria-label") ?? (e.getAttribute("aria-labelledby") ?? "").split(" ").map((id) => e.getRootNode().getElementById(id)?.textContent ?? "").join(" ")).trim()`
const OPTIONS = `(() => { ${DEEP} return all(document).filter((e) => e.getAttribute("role") === "option" && shown(e)).map((e) => (e.innerText ?? e.textContent).replace(/\\s+/g, "") + (e.getAttribute("aria-selected") === "true" ? " *" : "")) })()`

const section = (slug, theme) => ({ name: `${slug} ${theme}`, theme, height: 1000, width: 1400, query: ({ sessions }) => `?session=${sessions.main}&settings=${slug}&page-dom=settings`, run: async (side, { note, shot, wait }) => {
  await side.wait({ sel: "input[placeholder='Search settings']" }, { timeoutMs: 30_000 }); await wait(3500)
  await shot("before")
  const count = await side.evaluate(`${LIST}.length`)
  note("controls", count)
  for (let i = 0; i < count; i++) {
    const place = await side.evaluate(at(i, PLACE)); await wait(150)
    if (!place) { note(`${i + 1}`, "gone"); continue }
    const now = await side.evaluate(at(i, PLACE))
    if (now.off) { note(`${i + 1}`, `${now.role} is off`); continue }
    // It restarts OpenCode and covers the window. page-settings-parts.mjs plays that.
    if (await side.evaluate(at(i, NAME)) === "Use shared OpenCode service") continue
    // The server may answer a switch by changing another one, so its answer comes before the next press.
    await side.click({ x: Math.round(now.x), y: Math.round(now.y) }); await wait(1500)
    note(`${i + 1} pressed`, `${await side.evaluate(at(i, NAME))}: ${await side.evaluate(at(i, SAYS))}`)
    if (now.role !== "combobox") continue
    const options = await side.evaluate(OPTIONS)
    note(`${i + 1} offers`, options)
    if (i < 2) await shot(`list ${i + 1}`)
    await side.press("Escape"); await wait(500)
    note(`${i + 1} after Escape`, await side.evaluate(at(i, SAYS)))
  }
  await wait(700); await shot("after")
} })

export const scenarios = [section("general", "light"), section("notifications", "light"), section("general", "dark"), section("notifications", "dark"), section("chat", "light"), section("sessions", "light"), section("voice", "dark"), section("appearance", "dark")]
