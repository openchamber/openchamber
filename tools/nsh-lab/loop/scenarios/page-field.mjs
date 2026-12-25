// A search field drawn as page DOM (`?page-dom=settings`): typing, selection, paste, Undo and an input method, step by step.
const SEARCH = { sel: "input[placeholder='Search settings']" }
const ACTIVE = `let a=document.activeElement;while(a?.shadowRoot?.activeElement)a=a.shadowRoot.activeElement;`
const read = (side) => side.evaluate(`(()=>{${ACTIVE}return [a?.tagName,a?.value,a?.selectionStart,a?.selectionEnd]})()`)
const open = async (side, wait) => {
  await side.waitText("Issues and PRs", { timeoutMs: 30_000 }); await wait(1500)
  await side.click({ label: "Settings" }); await side.wait(SEARCH); await wait(1500)
}
const edit = async (side, { note, wait }, label) => {
  const say = async (what) => { await wait(250); note(`${label}: ${what}`, await read(side)) }
  await side.type("hello world"); await say("typed")
  await side.press("ArrowLeft"); await side.press("ArrowLeft"); await side.type("X"); await say("typed in the middle")
  await side.press("a", ["ctrl"]); await say("all selected")
  await side.paste("pasted text"); await say("pasted")
  await wait(700); await side.press("z", ["ctrl"]); await say("undo")
  await side.press("Z", ["ctrl", "shift"]); await say("redo")
  await side.press("End")
  for (const step of ["に", "にほ", "にほん"]) await side.page.client.send("Input.imeSetComposition", { text: step, selectionStart: step.length, selectionEnd: step.length })
  await say("composing")
  await side.page.client.send("Input.insertText", { text: "日本" }); await say("composed")
  await side.press("Home"); await side.type("a"); await say("typed at the start")
}
export const scenarios = [{ name: "search", height: 1000, query: () => "?page-dom=settings", run: async (side, ctx) => {
  const { kind, note, wait } = ctx
  await open(side, wait); await side.click(SEARCH); await wait(300); note("focused", await read(side))
  if (kind !== "react") {
    const drawn = await side.evaluate(`(()=>{${ACTIVE}return a?.classList.contains("pg-in")})()`)
    if (!drawn) throw new Error("The search field is not page DOM")
  }
  await edit(side, ctx, "search")
} }]
