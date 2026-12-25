// Settings > Usage draws only what changed: a refresh where only the countdown moved makes almost nothing new and keeps a half-typed token; new usage shows as in React.
const ANSWERS = `(() => { const real = window.fetch, resetAt = Date.parse("2027-02-03T10:00:00Z"); window.__used = 25
  const usage = (name, seconds) => ({ windows: { [name]: { usedPercent: window.__used, remainingPercent: 100 - window.__used, windowSeconds: seconds, resetAfterSeconds: Math.round((resetAt - Date.now()) / 1000), resetAt, resetAtFormatted: "Feb 3", resetAfterFormatted: null } } })
  const result = (providerId, providerName, usage) => new Response(JSON.stringify({ providerId, providerName, ok: true, configured: true, planLabel: "Pro", usage, fetchedAt: Date.now() }), { headers: { "content-type": "application/json" } })
  window.fetch = async (...given) => { const url = new URL(String(given[0]?.url ?? given[0]), location.href).pathname
    if (url.endsWith("/api/quota/providers")) return new Response(JSON.stringify({ providers: ["codex", "cursor"] }), { headers: { "content-type": "application/json" } })
    if (url.endsWith("/api/quota/codex")) return result("codex", "Codex", usage("weekly", 604800))
    if (url.endsWith("/api/quota/cursor")) return result("cursor", "Cursor", usage("billing_cycle", Math.round((resetAt - Date.now()) / 1000)))
    return real(...given) }
  window.__made = 0; window.__behind = 0
  // Only what is added inside the Settings window counts; the work status panel behind it follows the same usage.
  const up = (node) => node.parentNode ?? node.host ?? null
  const all = (node) => [...node.querySelectorAll("*")].flatMap((e) => e.shadowRoot ? [e, ...all(e.shadowRoot)] : [e])
  let settings = all(document).find((e) => e.matches("input[placeholder='Search settings']")); while (settings && settings.getBoundingClientRect().width < 1000) settings = up(settings)
  const inSettings = (node) => { for (let at = node; at; at = up(at)) if (at === settings) return true; return false }
  const watch = (root) => new MutationObserver((list) => { for (const { addedNodes } of list) for (const node of addedNodes) if (node.nodeType === 1) window[inSettings(node) ? "__made" : "__behind"] += 1 + node.querySelectorAll("*").length }).observe(root, { childList: true, subtree: true })
  const roots = (node) => { for (const e of node.querySelectorAll("*")) if (e.shadowRoot) { watch(e.shadowRoot); roots(e.shadowRoot) } }
  watch(document); roots(document); return true })()`
const TYPED = `(() => { const found = []; const look = (node) => { for (const e of node.querySelectorAll("*")) { if (e.shadowRoot) look(e.shadowRoot); if (e.matches("input, textarea") && e.value === "half-typed") found.push(e.value) } }; look(document); return found.length })()`
export const scenarios = [{ name: "usage draws what changed", height: 1500, query: ({ sessions }) => `?session=${sessions.main}&settings=usage`, run: async (side, { kind, wait, note, shot }) => {
  const refresh = { label: "Refresh usage" }, search = { sel: "input[placeholder='Search settings']" }
  await side.wait(refresh, { timeoutMs: 30_000 }); await wait(3000)
  const [button] = await side.find(refresh), [field] = await side.find(search), right = button.x + button.w + 20
  const within = ({ box }) => box.x < field.x + 1185 && box.y > field.y - 15 && box.y < field.y + 860
  const texts = async () => (await side.texts()).filter(within)
  // The chat behind the window is read too, so the page starts at its own title.
  const page = async () => { const all = (await texts()).filter(({ box }) => box.x > right).map(({ text }) => text.trim()), start = all.findIndex((text) => /^(Codex|Cursor) usage$/.test(text)); if (start < 0) throw Error("the Usage page is not on screen"); return all.slice(start).join(" ").replace(/last updated: \d+:\d+ [AP]M/i, "").replace(/\s+/g, " ") }
  const choose = async (name) => { const row = (await texts()).find(({ text, box }) => text === name && box.x < right && box.x > button.x - 250 && box.y > button.y + 100); await side.click({ x: Math.round(row.box.x + 8), y: Math.round(row.box.y + row.box.h / 2) }); await wait(1500) }
  const renew = async () => { await side.evaluate("window.__made = window.__behind = 0"); await side.click({ x: Math.round(button.x + button.w / 2), y: Math.round(button.y + button.h / 2) }); await wait(3500); return side.evaluate("window.__made") }
  await side.evaluate(ANSWERS); await renew(); await choose("Codex")
  const first = await page(); note("Codex", first); if (!first.includes("25")) throw Error(`no usage on the page: ${first}`)
  const made = await renew(); console.log(`R ${kind}: a refresh made ${made} elements, behind the window ${await side.evaluate("window.__behind")}`)
  if (kind !== "react" && made > 20) throw Error(`A refresh with the same usage made ${made} elements`)
  note("nothing new after a refresh", await page() === first); await shot("codex")
  await side.evaluate("window.__used = 60"); await renew(); note("new usage", await page()); await shot("new usage")
  await choose("Cursor"); note("Cursor", await page())
  const token = (await texts()).find(({ text, box }) => box.x > right && /^Paste token/.test(text)), inputs = await side.find({ sel: "input[type=password], input[placeholder='Paste token'], textarea[placeholder='Paste token']" }).catch(() => [])
  const at = token?.box ?? inputs[0]; if (!at) throw Error("no token field")
  await side.click({ x: Math.round(at.x + 20), y: Math.round(at.y + at.h / 2) }); await side.type("half-typed"); await wait(400)
  note("token typed", await side.evaluate(TYPED)); await side.evaluate("window.__used = 70"); await renew()
  note("token after a refresh", await side.evaluate(TYPED)); note("Cursor after a refresh", await page()); await shot("cursor")
} }]
