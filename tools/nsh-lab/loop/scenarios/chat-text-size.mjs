// Chat font size at 150%, set in Settings: a folded prompt shows two whole lines, in a wide chat and beside an open file.
const SIZE = { sel: '[aria-label="Chat font size percentage"]' }
const query = ({ sessions }) => `?session=${sessions.main}&settings=appearance`
export const scenarios = [["wide", 1280], ["beside a file", 1280]].map(([name, width]) => ({ name, width, height: 1100, query, run: async (side, { note, shot, wait }) => {
  await side.wait(SIZE, { timeoutMs: 30_000 }); await wait(1500)
  await side.click(SIZE); await wait(200)
  await side.press("a", ["ctrl"]); await side.paste("150"); await wait(1500)
  await side.click({ label: "Close settings" }); await wait(2500)
  if (name === "beside a file") {
    await side.click({ label: "Files" }); await wait(2500)
    await side.click({ text: "package.json" }); await wait(3000)
  }
  await shot("composer")
  const chat = { x: 320, y: 400 }
  for (let turn = 0; turn < 12; turn += 1) { await side.wheel(chat, { y: -1500 }); await wait(250) }
  await wait(1500)
  const texts = await side.texts()
  note("folded prompts", texts.filter(({ text, box }) => text.trim() === "Show more" && box.x > 280).length)
  await shot("first prompt")
} }))
