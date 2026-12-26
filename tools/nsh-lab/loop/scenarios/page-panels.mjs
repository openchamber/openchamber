// Panels drawn as page DOM (`?page-dom=board`): the same rows at the same places as in React.
const ROOTS = `(()=>{let parts=0;const walk=(n)=>{for(const e of n.querySelectorAll("*")){if(e.classList?.contains("pg"))parts+=e.querySelectorAll("*").length;if(e.shadowRoot)walk(e.shadowRoot)}};walk(document);return parts})()`
const LACKS = `JSON.stringify([...new Set(Array.from(window.frames).concat(window).flatMap((f) => { try { return [...(f.__pageLacks ?? [])] } catch { return [] } }))])`

const panel = (surface, open, steps) => ({
  // The app opens on a new chat and deletes its folder when another one opens, perhaps while it still reads it.
  expectedConsole: (text) => text.includes("cannot change to"),
  name: surface, theme: "dark", width: 1454, height: 841, query: () => `?page-dom=${surface}`,
  run: async (side, { note, shot, wait, kind }) => {
    await side.still({ quiet: 1500, limit: 15000 })
    const chat = (await side.texts()).find(({ text, box }) => box.x < 200 && text.startsWith("Повтор"))
    await side.click({ x: chat.box.x + 20, y: chat.box.y + 8 }); await wait(3000)
    await open(side)
    for (const [name, act, words] of steps) {
      await act?.(side); await wait(3000)
      if (kind !== "react") {
        const parts = await side.evaluate(ROOTS)
        console.log(`${surface}, ${name}: ${parts} parts on the page, lacks ${await side.evaluate(LACKS)}`)
        if (!parts) throw Error("The panel is not page DOM")
      }
      const texts = await side.texts()
      for (const word of words) {
        const found = texts.findLast(({ text, box }) => text.trim() === word)
        note(`${name}: ${word}`, found ? [found.box.x, found.box.y].map((at) => Math.round(at / 2)) : null)
      }
      await shot(name)
    }
  },
})
export const scenarios = [
  panel("board", (side) => side.click({ text: "Issues and PRs" }), [["no remote", null, ["relay-desk", "Open settings"]]]),
]
