// The chat as page elements (?page-dom=chat) and as the engine draws it: a table that comes back and the wheel.

const SIDEBAR = 285
const LINE = "Explored codebase"
const near = (a, b) => Math.abs(a - b) <= 4

const chat = (surface) => ({ name: `chat ${surface}`, query: ({ sessions }) => `?session=${sessions.main}&page-dom=${surface}`, run: async (side, { note, shot, wait }) => {
  await side.wait({ contains: LINE }, { timeoutMs: 30_000 }); await wait(2500)
  const row = async (name) => (await side.find({ contains: name })).filter(({ x }) => x < SIDEBAR).at(-1)
  const [other, first] = [await row("Міграція налаштувань"), await row("Повтор запиту")]
  const table = async () => (await side.find({ contains: "Сервер відповів 404" })).map(({ x, w }) => [Math.round(x), Math.round(w)])
  await side.wheel({ x: 700, y: 400 }, { y: -500 }); await wait(500)
  const before = await table()
  // The engine has no element for a cell: there the search finds the text in it.
  if (surface !== "none") note("the table", before)
  await side.click({ x: other.x + 30, y: other.cy }); await wait(1200)
  await side.click({ x: first.x + 30, y: first.cy }); await wait(1200)
  note("the table after another chat", JSON.stringify(await table()) === JSON.stringify(before))
  const [{ y: from }] = await side.find({ contains: LINE })
  await side.wheel({ x: 700, y: 400 }, { y: -100 }); await wait(500)
  const [{ y: to }] = await side.find({ contains: LINE })
  note("the wheel moves the chat by 100", near(to - from, 100))
  await shot("end")
} })

export const scenarios = [chat("chat"), chat("none")]
