// The Customize sections button opens its panel and closes it again, by mouse and by Return.
// React fetches the panel with its first press, so that one is given time.
const NAME = "Customize sections"
const panel = async (side) => (await side.texts()).some(({ text, box }) => box.x > 250 && text.trim() === "Sections" || /^New section$/.test(text.trim()))
const button = async (side) => { const at = (await side.find({ label: NAME })).find(({ x }) => x < 320); if (!at) throw new Error("no button"); return { x: at.cx, y: at.cy, box: at } }
// Chrome clicks a focused button on Return only when the key also carries its character.
const enter = async (side) => {
  const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 }
  await side.page.client.send("Input.dispatchKeyEvent", { type: "keyDown", ...key, text: "\r" })
  await side.page.client.send("Input.dispatchKeyEvent", { type: "keyUp", ...key })
}
const run = async (side, { note, shot, wait }) => {
  await side.waitText("Issues and PRs", { timeoutMs: 30_000 }); await wait(1500)
  const { x, y, box } = await button(side)
  const at = { x, y }
  const see = async (name) => { await wait(700); note(name, await panel(side)); await shot(name) }
  await see("start")
  await side.click(at)
  for (let i = 0; i < 40 && !await panel(side); i++) await wait(250)
  await see("first press opens")
  let held
  await side.drag(at, { ms: 300, during: async () => { held = await panel(side) } })
  note("while the second press is held", held)
  await see("second press closes")
  await side.click(at); await see("third press opens")
  await side.click({ x: box.x + 2, y: box.y + 2 }); await see("press on the button's corner closes")
  await side.click(at); await see("opens again")
  await side.click({ x: 900, y: 500 }); await see("press in the chat closes")
  await side.click(at); await see("opens after the chat")
  await side.click({ x: x - 60, y }); await see("press on the search field closes")
  await side.click(at); await see("opens after the search field")
  await side.press("Escape"); await see("Escape closes")
  await side.click(at); await see("opens after Escape")
  await side.click({ label: "Display mode" }); await see("press on Display mode closes")
  note("Display mode menu", (await side.texts()).some(({ text }) => text.trim() === "Select sessions"))
  await side.press("Escape"); await see("Escape closes the menu")
  await side.click(at); await see("opens after the menu")
  await enter(side); await see("Return on the button closes")
  await enter(side); await see("Return again opens")
}
export const scenarios = [{ name: "light", run }, { name: "narrow", width: 1000, height: 700, run }]
