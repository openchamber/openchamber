// A page where nothing happens asks for no frames. An endless motion that is not drawn shows only here.
const WATCH_MS = 2000
const MOST = 20

const counter = `(() => {
  if (window.__asked) { window.__asked.count = 0; return }
  const asked = window.__asked = { count: 0 }, real = window.requestAnimationFrame.bind(window)
  window.requestAnimationFrame = (run) => { asked.count += 1; return real(run) }
})()`

export const scenarios = [{
  name: "rests with Settings open and after them",
  run: async (side, { kind, note, wait }) => {
    const field = { sel: "input[placeholder='Search settings']" }, busy = []
    const rests = async (where) => {
      await wait(3000)
      await side.evaluate(counter)
      await wait(WATCH_MS)
      const count = await side.evaluate("window.__asked.count")
      console.log(`${kind.padEnd(5)} ${where}: ${count} frames in ${WATCH_MS} ms`)
      note(`${where}, at rest`, count <= MOST)
      if (count > MOST) busy.push(`${where}: ${count} frames`)
    }
    await side.waitText("Issues and PRs", { timeoutMs: 30_000 })
    await wait(6000)
    await rests("chat")
    await side.click({ label: "Settings" })
    await side.wait(field)
    await rests("Settings")
    await side.press("Escape")
    await side.wait(field, { gone: true })
    await rests("chat after Settings")
    if (kind !== "react" && busy.length) throw Error(`The page never rests: ${busy.join("; ")}`)
  },
}]
