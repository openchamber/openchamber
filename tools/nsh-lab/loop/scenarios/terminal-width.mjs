// The terminal's lines after its panel changes width: moved to the bottom, narrowed by Git beside it and wide again. With the page layer (`?page-dom=context`) and without.
// The kit reads up to 120 characters of a text, so the window keeps the widest terminal below that. At 1300 its room is within 0.01 px of a whole
// column: React takes 111 there and NSH 112, for they round a character's width differently.
const WIDTH = 1290, RAIL = WIDTH - 54
// React paints its terminal into a canvas. This keeps what is on it: text by its place, gone once a fill covers it.
const WATCH = `(() => {
  const drawn = window.__terminalInk = new Map(), proto = CanvasRenderingContext2D.prototype, { fillText, fillRect } = proto
  const of = (context) => drawn.get(context.canvas) ?? drawn.set(context.canvas, new Map()).get(context.canvas)
  proto.fillText = function (text, x, y, ...rest) { of(this).set(x + ":" + y, { text, x, y }); return fillText.call(this, text, x, y, ...rest) }
  proto.fillRect = function (x, y, w, h) { if (w > 3 && h > 3) for (const [key, at] of of(this)) if (at.x >= x && at.x < x + w && at.y >= y && at.y < y + h) of(this).delete(key); return fillRect.call(this, x, y, w, h) }
})()`
const INK = `[...window.__terminalInk].filter(([canvas]) => canvas.isConnected && canvas.getBoundingClientRect().width > 100).flatMap(([, texts]) => [...texts.values()])`
const FIRST = "$ echo LONG"

// Rows of the terminal from the first command on: pieces at one height, left to right.
const rows = (pieces) => {
  const lines = new Map()
  for (const { text, x, y } of pieces) lines.set(Math.round(y), [...(lines.get(Math.round(y)) ?? []), { text, x }])
  const all = [...lines].sort(([a], [b]) => a - b).map(([, parts]) => parts.sort((a, b) => a.x - b.x))
  // A canvas draws no blanks, so words are compared without them.
  const texts = all.map((parts) => parts.map(({ text }) => text).join("").replace(/\s/g, "")).filter(Boolean)
  return texts.slice(texts.findIndex((text) => text.includes(FIRST.replace(/\s/g, ""))))
}
const make = (by, surface, prompt) => ({
  name: `${prompt ? "long prompt" : "lines"} ${by}`, theme: "dark", width: WIDTH, height: 841,
  query: ({ sessions }) => `?session=${sessions.main}&page-dom=${surface}`,
  run: async (side, { note, wait, shot, kind }) => {
    await side.waitText("Issues and PRs", { timeoutMs: 30_000 }); await wait(6000)
    if (kind === "react") await side.evaluate(WATCH)
    const tap = async (labelPrefix, options) => { const at = (await side.find({ labelPrefix })).find(({ x, w }) => x >= RAIL && w > 0); await side.click({ x: at.cx, y: at.cy }, options); await wait(2500) }
    const print = async (text) => { await side.type(text); await side.press("Enter"); await wait(1200) }
    const lines = async (name) => {
      await wait(1500); await shot(name)
      const pieces = kind === "react" ? await side.evaluate(INK) : await (async () => {
        const texts = await side.texts(), first = texts.find(({ text }) => text.includes(FIRST))
        if (!first) throw Error(`${name}: the terminal lost its first command`)
        return texts.filter(({ text, box }) => box.y >= first.box.y && box.x >= first.box.x - 2 && box.y < 810 && !text.startsWith("Stage files") && Math.abs(box.h - first.box.h) < 2 && box.x < first.box.x + (name === "wide" ? 600 : name === "narrow" ? 400 : 960)).map(({ text, box }) => ({ text, x: box.x, y: box.y }))
      })()
      const seen = rows(pieces); if (seen.length < 3) throw Error(`${name}: only ${JSON.stringify(seen)}`)
      note(name, seen)
    }
    await tap("Terminal")
    await print(`PS1='${prompt}$ '; clear`)
    await print("echo LONG $(seq -s ' ' 100 120) end")
    if (!prompt) await print("printf 'word%.0s ' $(seq 6); echo")
    await lines("wide")
    await tap("Terminal", { button: "right" }); await side.click({ text: "Move panel to the bottom" }); await wait(2500); await lines("bottom")
    await side.click({ x: 650, y: 760 }); await print("echo after"); await lines("typed at the bottom")
    await tap("Git"); await lines("narrow")
    await tap("Git"); await lines("wide again")
  },
})
const LONG = "a-prompt-longer-than-the-terminal-beside-git "
// A long prompt with the page layer on is left out: NSH loses the output above the prompt when the panel moves. Add it with the fix.
export const scenarios = [make("page", "context", ""), make("engine", "none", ""), make("engine", "none", LONG)]
