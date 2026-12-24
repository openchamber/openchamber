// The project selector of a Settings page: Escape hands the keyboard back to it, and Enter opens it again.
const focused = `(()=>{let a=document.activeElement;while(a?.shadowRoot?.activeElement)a=a.shadowRoot.activeElement;return [a?.getAttribute("role") ?? a?.tagName, a?.getAttribute("aria-label")]})()`
// Chrome clicks a focused button on Return only when the key also carries its character.
const enter = async (side) => {
  const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 }
  await side.page.client.send("Input.dispatchKeyEvent", { type: "keyDown", ...key, text: "\r" })
  await side.page.client.send("Input.dispatchKeyEvent", { type: "keyUp", ...key })
}
export const scenarios = [{ name: "keyboard", run: async (side, { note, shot, wait }) => {
  const options = async () => (await side.controls()).filter(({ role }) => role === "option").length
  await side.waitText("Issues and PRs", { timeoutMs: 30_000 }); await wait(1500)
  await side.click({ label: "Settings" }); await side.wait({ sel: "input[placeholder='Search settings']" }); await wait(500)
  const [field] = await side.find({ sel: "input[placeholder='Search settings']" })
  await side.wheel({ x: field.x + 40, y: field.y + 200 }, { y: 900 }); await wait(500)
  const nav = (await side.texts()).find(({ text, box }) => text === "Agents" && box.x > field.x && box.x < field.x + field.w)
  await side.click({ x: nav.box.x + 10, y: nav.box.y + nav.box.h / 2 }); await wait(1500)
  await side.click({ label: "Switch project" }); await wait(1500); note("opened", await options())
  await side.press("Escape"); await wait(500); note("after Escape", [await options(), await side.evaluate(focused)])
  await enter(side); await wait(500); note("after Enter", await options()); await shot("reopened")
  await side.press("Escape"); await wait(500); note("closed again", await options())
  await side.press("Escape"); await wait(800); note("Settings gone", (await side.find({ sel: "input[placeholder='Search settings']" })).length)
} }]
