// Compaction and cache warming in Settings > Sessions reach the server: a choice is still there after a reload.
const STATE = `(() => { const all = (root) => [...root.querySelectorAll("*")].flatMap((e) => [e, ...(e.shadowRoot ? all(e.shadowRoot) : [])])
  const list = all(document), chips = list.find((e) => /keep idle|warm/i.test(e.getAttribute("aria-label") ?? "") && e.getAttribute("role") === "group")
  const label = window.__kit.texts().find((t) => t.text === "Compact automatically")?.box
  const box = label && list.find((e) => { const r = e.getBoundingClientRect(); return (e.type === "checkbox" || e.hasAttribute("aria-checked") || e.getAttribute("role") === "checkbox") && Math.abs(r.y + r.height / 2 - label.y - label.h / 2) < 14 })
  return { warming: chips ? all(chips).filter((e) => e.hasAttribute("aria-pressed")).map((e) => [e.textContent.trim(), e.getAttribute("aria-pressed"), e.getAttribute("aria-disabled") === "true" || e.disabled === true]) : null, compact: box ? box.getAttribute("aria-checked") ?? String(box.checked) : null } })()`
const WARM = "Keep idle sessions warm"
const query = ({ sessions }) => `?session=${sessions.main}&settings=sessions`
export const scenarios = [{ name: "session context", height: 1500, query, run: async (side, { kind, wait, note, shot }) => {
  // With a label given, the text beside that label is meant.
  const press = async (text, label = text) => {
    await side.waitText(label, { timeoutMs: 30_000 }); await wait(1500)
    for (let turn = 0; turn < 14; turn++) {
      const texts = await side.texts(), row = texts.find((t) => t.text === label)
      const target = row && texts.find((t) => t.text === text && Math.abs(t.box.y + t.box.h / 2 - row.box.y - row.box.h / 2) < 40)
      if (target && row.box.y > 200 && row.box.y < 1250) return side.click({ x: Math.round(target.box.x + target.box.w / 2), y: Math.round(target.box.y + target.box.h / 2) })
      await side.wheel({ x: 900, y: 700 }, { y: row ? Math.max(-600, Math.min(600, row.box.y - 700)) : 600 }); await wait(500)
    }
    throw Error(`never in view: ${text}`)
  }
  const state = () => side.evaluate(STATE)
  await press("Compact automatically"); await wait(1500)
  const chosen = await state(); console.log(`R ${kind}: ${JSON.stringify(chosen)}`)
  // The per-session choice and its duration are held by OpenChamber's own server, compaction by OpenCode's config.
  if (chosen.warming?.find(([name]) => name === "Chosen sessions")?.[2] !== false) throw Error(`cache warming cannot be chosen: ${JSON.stringify(chosen)}`)
  await press("Chosen sessions", WARM); await wait(1500)
  await press("1 hour", WARM); await wait(700)
  const option = (await side.texts()).filter(({ text }) => text === "2 hours").at(-1).box
  await side.click({ x: Math.round(option.x + option.w / 2), y: Math.round(option.y + option.h / 2) }); await wait(1500)
  const before = await state(); note("chosen", before); await shot("chosen")
  await side.evaluate("setTimeout(() => location.reload(), 50), true"); await wait(1500); await side.waitText("Compact automatically", { timeoutMs: 30_000 }); await wait(2500)
  note("after a reload", await state())
  note("duration after a reload", (await side.texts()).some(({ text }) => text === "2 hours"))
  await press("Compact automatically"); await press("2 hours", WARM); await wait(700)
  const hour = (await side.texts()).filter(({ text }) => text === "1 hour").at(-1).box
  await side.click({ x: Math.round(hour.x + hour.w / 2), y: Math.round(hour.y + hour.h / 2) }); await wait(1500); await press("Off", WARM); await wait(1500)
  note("put back", await state())
} }]
