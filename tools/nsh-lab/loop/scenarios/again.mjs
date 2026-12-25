// Settings pages that keep their answers come whole the second time without waiting for a slow server, and stay whole as the answers land. The theme list does not move.
import { arrival, watch, watcher } from "./whole.mjs"
const SLOW = `(() => { const real = window.fetch; window.fetch = async (...given) => { if (!/PUT|POST|PATCH|DELETE/.test(given[1]?.method ?? given[0]?.method ?? "")) await new Promise((done) => setTimeout(done, 600)); return real(...given) }; return true })()`
const KEPT = ["Appearance", "Routing", "Extensions", "Web search", "Snippets", "Magic prompts"]
export const scenarios = [{ name: "settings pages again", height: 1500, run: async (side, { kind, note, wait, shot }) => {
  await side.waitText("Issues and PRs", { timeoutMs: 30_000 }); await wait(4000)
  await side.evaluate(watcher); await side.click({ label: "Settings" })
  const search = { sel: "input[placeholder='Search settings']" }; await side.wait(search); await wait(2500)
  const [field] = await side.find(search), right = field.x + field.w + 14, torn = []
  const listed = async () => (await side.texts()).filter(({ text, box, fontSize }) => box.x > field.x && box.x < right - 40 && box.y > field.y + 30 && box.y + box.h < field.y + 830 && fontSize === "13.5px" && !/^(beta|new)$/i.test(text))
  let themes = ""
  const place = async () => (await side.texts()).filter(({ text, box }) => box.x > right && /^(Aura|Aurora|Ayu|Carbonfox|Catppuccin|Cursor|OpenChamber.*)$/.test(text)).map(({ text, box }) => `${text}@${Math.round(box.y - field.y)}`).join(" ")
  for (const round of [1, 2]) {
    if (round === 2) await side.evaluate(SLOW)
    await side.wheel({ x: field.x + 40, y: field.y + 200 }, { y: -9000 }); await wait(500)
    const done = new Set()
    for (let turn = 0; turn < 6; turn++) {
      const rows = (await listed()).filter(({ text }) => !done.has(text)); if (!rows.length && turn) break
      for (const { text, box } of rows) {
        done.add(text); if (!KEPT.includes(text)) continue; const press = () => side.click({ x: box.x + 10, y: box.y + box.h / 2 })
        if (round === 1) { await press(); await wait(1500); if (text === "Appearance") themes = await place(); continue }
        const seen = await watch(side, right, 1300, press), came = arrival(seen)
        // The time of the last refresh changes in its place.
        if (came) came.late = came.late.filter(([name]) => !/^Last updated/.test(name))
        const line = came ? `shows ${came.first} ms, ${came.late.length} late: ${came.late.slice(0, 6).map(([name, at]) => `${name}@${at}`).join(" | ")}` : "nothing changed"
        console.log(`A ${kind} ${text}: ${line}`)
        if (text === "Appearance") {
          const now = await place(); console.log(`A ${kind} theme list: ${themes} then ${now}`)
          if (now !== themes) torn.push(`Appearance (theme list ${themes} then ${now})`)
        }
        if (!came || came.late.length || came.first > 590) torn.push(`${text} (${line})`)
      }
      await side.wheel({ x: field.x + 40, y: field.y + 200 }, { y: 900 }); await wait(500)
    }
    if (round === 2) note("pages", [...done])
  }
  await shot("last")
  if (kind !== "react" && torn.length) throw Error(`These pages did not come whole the second time: ${torn.join("; ")}`)
} }]
