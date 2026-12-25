// Settings > Sessions opens from its last known values while the server is slow, and shows a choice made just before.
const SLOW = `(() => { const real = window.fetch; window.fetch = async (...given) => { const url = String(given[0]?.url ?? given[0]); if (/settings|small-model|config|compat|session\\?limit/.test(url) && !/PUT|POST/.test(given[1]?.method ?? given[0]?.method ?? "")) await new Promise((done) => setTimeout(done, 1500)); return real(...given) }; return true })()`
const TITLES = ["New sessions", "Use default small model", "Keep idle sessions warm", "Compact automatically"]
export const scenarios = [{ name: "sessions from what is known", height: 1500, run: async (side, { kind, wait, note, shot }) => {
  await side.waitText("Issues and PRs", { timeoutMs: 30_000 }); await wait(3000)
  await side.click({ label: "Settings" }); const search = { sel: "input[placeholder='Search settings']" }
  await side.wait(search); await wait(2500)
  const [field] = await side.find(search), right = field.x + field.w + 14
  const page = async () => (await side.texts()).filter(({ box }) => box.x > right)
  const go = async (name) => {
    const row = (await side.texts()).find(({ text, box }) => text === name && box.x > field.x - 40 && box.x < right - 40 && box.y > field.y + field.h)
    await side.click({ x: Math.round(row.box.x + 10), y: Math.round(row.box.y + row.box.h / 2) })
  }
  const press = async (text) => {
    for (let turn = 0; turn < 12; turn++) {
      const row = (await page()).find((t) => t.text === text)
      if (row && row.box.y > 250 && row.box.y < 1150) return side.click({ x: Math.round(row.box.x + row.box.w / 2), y: Math.round(row.box.y + row.box.h / 2) })
      await side.wheel({ x: right + 300, y: 700 }, { y: row ? Math.max(-600, Math.min(600, row.box.y - 700)) : 600 }); await wait(500)
    }
    throw Error(`never in view: ${text}`)
  }
  const state = async () => { const texts = (await page()).map(({ text }) => text); return [...TITLES.map((title) => texts.includes(title)), texts.length] }
  await go("Sessions"); await wait(3000)
  // Without the default small model its own model field shows: more texts than before.
  const full = await state(); await press("Use default small model"); await wait(1500)
  const chosen = await state(); note("the choice changes the page", [chosen[4] > full[4], chosen.slice(0, 4)])
  await go("Notifications"); await wait(2500)
  await side.evaluate(SLOW); await go("Sessions"); await wait(700)
  const eligible = async () => (await page()).map(({ text }) => text).filter((text) => /eligible|Loading sessions/i.test(text))
  const counted = await eligible(), early = await state(); console.log(`R ${kind}: before ${full} chosen ${chosen} 700 ms after the click ${early} ${counted}`)
  if (kind !== "react" && String(early) !== String(chosen)) throw Error(`Sessions did not open from what is known: ${early} instead of ${chosen}`)
  await wait(4500)
  note("sessions to clean up", await eligible())
  note("after the refresh", String(await state()) === String(chosen)); await shot("refreshed")
  await press("Use default small model"); await wait(2500)
  note("put back", String(await state()) === String(full))
} }]
