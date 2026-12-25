// General opens from its last known values while the server is slow; the refresh keeps a saved variable and a half-typed proxy.
const SLOW = `(() => { const real = window.fetch; window.fetch = async (...given) => { const url = String(given[0]?.url ?? given[0]); if (/environment|health|shells|guests|settings/.test(url) && !/PUT|POST/.test(given[1]?.method ?? given[0]?.method ?? "")) await new Promise((done) => setTimeout(done, 1500)); return real(...given) }; return true })()`
const NAME = "LOOP_HELD_VALUE"
const PROXY = { sel: "input[placeholder='http://127.0.0.1:7890']" }
export const scenarios = [{ name: "general from what is known", height: 1500, run: async (side, { kind, wait, note, shot }) => {
  await side.waitText("Issues and PRs", { timeoutMs: 30_000 }); await wait(3000)
  await side.click({ label: "Settings" }); const search = { sel: "input[placeholder='Search settings']" }
  await side.wait(search); await wait(2500)
  const [field] = await side.find(search), right = field.x + field.w + 14
  const go = async (name) => {
    const row = (await side.texts()).find(({ text, box }) => text === name && box.x > field.x - 40 && box.x < right - 40 && box.y > field.y + field.h)
    await side.click({ x: Math.round(row.box.x + 10), y: Math.round(row.box.y + row.box.h / 2) })
  }
  const texts = async () => (await side.texts()).filter(({ box }) => box.x > right).map(({ text }) => text)
  const proxy = () => side.evaluate(`(() => { const all = (root) => [...root.querySelectorAll("*")].flatMap((e) => [e, ...(e.shadowRoot ? all(e.shadowRoot) : [])]); const e = all(document).find((e) => e.placeholder === "http://127.0.0.1:7890"); return e && [e.value, e.disabled] })()`)
  // The page is longer than the window: turn the wheel until the thing is in the middle part, then use it.
  const press = async (target) => {
    for (let turn = 0; turn < 12; turn++) {
      const [found] = await side.find(target)
      if (found && found.cy > 250 && found.cy < 1150) return side.click({ x: Math.round(found.cx), y: Math.round(found.cy) })
      await side.wheel({ x: right + 300, y: 700 }, { y: found ? Math.max(-600, Math.min(600, found.cy - 700)) : 600 }); await wait(500)
    }
    throw Error(`never in view: ${JSON.stringify(target)}`)
  }
  await go("General"); await side.wait(PROXY); await wait(1500)
  await press({ label: "Variable name" }); await side.type(NAME)
  await press({ label: "Variable value" }); await side.type("one"); await wait(300)
  const [value] = await side.find({ label: "Variable value" })
  const add = (await side.texts()).find(({ text, box }) => text === "Add" && box.x > right && Math.abs(box.y + box.h / 2 - value.cy) < 30).box
  await side.click({ x: Math.round(add.x + add.w / 2), y: Math.round(add.y + add.h / 2) }); await wait(2500)
  note("saved", (await texts()).includes(NAME))
  await go("Notifications"); await wait(2500)
  await side.evaluate(SLOW); await go("General"); await wait(700)
  const early = [(await texts()).includes(NAME), await proxy()]
  console.log(`R ${kind}: 700 ms after the click ${JSON.stringify(early)}`)
  if (kind !== "react" && !(early[0] && early[1]?.[1] === false)) throw Error(`General did not open from what is known: ${JSON.stringify(early)}`)
  if (kind === "react") await wait(1500)
  await press(PROXY); await side.type("http://half")
  await wait(3000)
  note("after the refresh", [(await texts()).includes(NAME), await proxy()])
  await shot("refreshed")
  await press({ label: `Remove ${NAME}` }); await wait(2500)
  note("removed", !(await texts()).includes(NAME))
} }]
