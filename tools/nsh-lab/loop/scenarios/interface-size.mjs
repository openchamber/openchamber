// Interface font size at 130%, set in Settings: the sidebar, the chat, the composer and Settings grow together.
const SIZE = { sel: '[aria-label="Font size percentage"]' }
const rounded = (value) => Math.round(parseFloat(value) * 10) / 10
const sizes = async (side, names) => {
  const texts = await side.texts()
  return Object.fromEntries(names.map((name) => {
    const found = texts.find(({ text }) => text.trim().startsWith(name))
    return [name, found ? [rounded(found.fontSize), rounded(found.lineHeight)] : "missing"]
  }))
}
const query = ({ sessions }) => `?session=${sessions.main}&settings=appearance`
export const scenarios = [{ name: "interface size", height: 1500, query, run: async (side, { note, shot, wait }) => {
  const settings = ["General", "Color mode", "Browse themes", "Interface font size"]
  const page = ["Issues and PRs", "Pinned", "Готово.", "Змінені файли", "Тест на скасування"]
  await side.wait(SIZE, { timeoutMs: 30_000 }); await wait(1500)
  note("settings at 100%", await sizes(side, settings))
  await side.click(SIZE); await wait(200)
  await side.press("a", ["ctrl"]); await side.paste("130"); await wait(1500)
  note("settings at 130%", await sizes(side, settings))
  await shot("settings at 130%")
  await side.click({ label: "Close settings" }); await wait(2500)
  note("chat at 130%", await sizes(side, page))
  const all = await side.texts()
  const at = (start, fits = () => true) => all.find(({ text, box }) => text.trim().startsWith(start) && fits(box))?.box
  const [reply, link, title] = [at("Готово."), at("Issues and PRs"), at("Повтор запиту", ({ y }) => y < 45)]
  note("reply and sidebar start", [Math.round(reply.x / 4), Math.round(link.x / 4)])
  note("title in the middle of a 52 px bar", title ? Math.abs(title.y + title.h / 2 - 26) <= 2 : "missing")
  const work = all.find(({ text, box }) => text.trim() === "Session" && box.x > 1000)?.box
  const footer = all.filter(({ text, box }) => text.trim() === "Build" && box.y > 1300).at(-1)?.box
  const near = (value) => value === undefined ? "missing" : Math.round(value / 4)
  note("title and work status start", [near(title?.x), near(work?.x)])
  note("gap under the composer", near(footer && 1500 - footer.y - footer.h / 2))
  await shot("chat at 130%")
} }]
