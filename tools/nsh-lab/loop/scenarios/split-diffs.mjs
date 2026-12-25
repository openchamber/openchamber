// An opened Edit with its two halves side by side, and a new file in one column. Where a changed line wraps, React also marks the space at its end.
const TITLE = /^(Write File|Edit File|Apply Patch|Patch)$/
const PROBE = `(x, y) => {
  const deep = (root) => { const own = [...root.elementsFromPoint(x, y)]; return own.flatMap((e) => e.shadowRoot && e.shadowRoot !== root ? [...deep(e.shadowRoot), e] : [e]) }
  const all = [...new Set(deep(document))], r = (n) => Math.round(n)
  const up = []; for (let e = all[0]; e; e = e.parentElement ?? e.getRootNode().host) up.push(e)
  const scrollers = up.filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight - e.clientHeight > 1 && e.clientHeight < innerHeight * 0.75)
  const block = up.find((e) => parseFloat(getComputedStyle(e).borderTopLeftRadius) > 3)
  const fill = up.map((e) => getComputedStyle(e).backgroundColor).find((c) => !/rgba\\(.*, 0\\)|transparent/.test(c))
  const px = (c) => { const k = new OffscreenCanvas(1, 1).getContext('2d'); k.fillStyle = c; k.fillRect(0, 0, 1, 1); return [...k.getImageData(0, 0, 1, 1).data].slice(0, 3) }
  const b = block?.getBoundingClientRect()
  return { block: b && { top: r(b.top), h: r(b.height), w: r(b.width) }, scroll: scrollers.map((e) => ({ top: r(e.getBoundingClientRect().top), h: r(e.clientHeight), of: r(e.scrollHeight) })), fill: fill && px(fill) }
}`
const tools = (side, { note, shot, wait, kind }, height = 841) => {
  const words = async () => (await side.texts()).map(({ text, box }) => ({ text: text.trim(), x: Math.round(box.x), y: Math.round(box.y), h: Math.round(box.h), w: Math.round(box.w) })).filter(({ text, x, y }) => text && x > 285 && x < 1090 && y > 40 && y < height - 135)
  const titles = async () => { const all = await words(); return all.filter(({ text }) => TITLE.test(text)).sort((a, b) => a.y - b.y).map((title) => ({ ...title, line: all.filter(({ y }) => Math.abs(y - title.y) < 9).sort((a, b) => a.x - b.x).map(({ text }) => text).join("") })) }
  const row = async (name, n = -1) => (await titles()).filter(({ line }) => line.includes(name)).at(n)
  const press = async (at) => { await side.click({ x: at.x + 8, y: at.y + at.h / 2 }); await wait(1600) }
  const unfold = async (re) => { const at = (await words()).filter(({ text }) => re.test(text)).sort((a, b) => a.y - b.y); return at }
  const group = async () => {
    const inner = async () => (await unfold(/^Changed/)).filter(({ x }) => x < 360).at(-1)
    if (!await inner()) await press((await unfold(/^Worked/)).at(-1))
    await press(await inner())
  }
  return { words, titles, row, press, unfold, group,
    open: async (label, name, n = -1) => {
      await press(await row(name, n)); const over = await row(name, n); await side.wheel({ x: 300, y: over.y - 60 }, { y: 1000 }); await wait(900); await side.away(); await wait(500); await shot(label)
      const after = await titles(), at = after.filter(({ line }) => line.includes(name)).at(n), all = (await words()).filter(({ y }) => y > at.y + 14).sort((a, b) => Math.abs(a.y - b.y) < 9 ? a.x - b.x : a.y - b.y)
      const below = after[after.indexOf(at) + 1]
      note(`${label} height`, below ? below.y - at.y - 32 : null)
      const inside = all.filter(({ y }) => !below || y < below.y - 6)
      note(`${label} first words`, inside.slice(0, 40).map(({ text }) => text).join("").replace(/\s/g, "").slice(0, 28))
      const code = inside.find(({ x, y }) => x > 372 && y > at.y + 60) ?? inside.at(-1)
      if (code) {
        const seen = await side.evaluate(`(${PROBE})(${code.x + 2}, ${code.y + code.h / 2})`)
        const rel = (o) => ({ ...o, top: undefined })
        note(`${label} block`, seen.block && rel(seen.block)); note(`${label} scroll`, seen.scroll.map(rel)); note(`${label} line`, seen.fill)
      }
      return after
    } }
}
const expectedConsole = (message) => /^\[bootstrap\] environment initialization failed .*Location not found/.test(message)
const file = (path, patch, extra = {}) => ({ file: path, patch: `--- a/${path}\n+++ b/${path}\n${patch}`, additions: 3, deletions: 1, ...extra })
const long = "const message = translate('settings.saved', { projects: openProjects.map((project) => project.name).join(', '), count: openProjects.length })"
const ROWS = [
  ["edit", { path: "src/words.ts", oldString: "a", newString: "b" }, [file("src/words.ts", [
    "@@ -5,3 +5,3 @@", " keep one", "-old", "+new", " keep two",
    "@@ -20,3 +20,3 @@", " keep one", "-let total = price * count;", "+let total = cost * count;", " keep two",
    "@@ -40,4 +40,5 @@", " keep one", "-const first = load(alpha);", "-return first;", "+const second = read(beta, gamma);", "+log(second);", "+return second;", " keep two",
    "@@ -60,2 +61,2 @@", " keep one", "-the quick brown fox jumps", "+the slow red fox jumps",
    "@@ -70,3 +71,4 @@", " keep one", "-save(alpha);", "+open(file);", "+check(file);", "+save(alphabet);", " keep two",
    "@@ -80,3 +83,2 @@", " keep one", "-removed line here", "-another = value.name", "+another = value.title", "@@ -86,4 +88,4 @@", " keep one", "-show(key());", "-", "+show(key(), !on());", "+const filled = 1;", " keep two",
    "@@ -92,2 +94,2 @@", " keep one", "-// привіт світ", "+// привіт світе",
    "@@ -110,3 +112,3 @@", " keep one", "-const message = null", `+${long}`, " keep two", ""].join("\n"))]],
  ["edit", { path: "src/created.ts", oldString: "a", newString: "b" }, [{ file: "src/created.ts", additions: 2, deletions: 0, patch: "diff --git a/src/created.ts b/src/created.ts\nnew file mode 100644\n--- /dev/null\n+++ b/src/created.ts\n@@ -0,0 +1,2 @@\n+const one = 1\n+const two = 2\n" }]],
  ["edit", { path: "src/last.ts", oldString: "a", newString: "b" }, [file("src/last.ts", "@@ -1 +1 @@\n-old\n+new\n")]],
]
const NAMES = [["changed words", "words.ts"], ["new file", "created.ts"]]
const TINTS = `(points) => {
  const px = (c) => { const k = new OffscreenCanvas(1, 1).getContext("2d"); k.fillStyle = c; k.fillRect(0, 0, 1, 1); return [...k.getImageData(0, 0, 1, 1).data].slice(0, 3).join() }
  const top = (x, y) => { let root = document, e; for (;;) { const next = root.elementFromPoint(x, y); if (!next || next === e) return e; e = next; if (!e.shadowRoot) return e; root = e.shadowRoot } }
  const fill = (e) => { for (; e; e = e.parentElement ?? e.getRootNode().host) { const c = getComputedStyle(e).backgroundColor; if (!/, 0\\)$|transparent/.test(c)) return px(c) } }
  return points.map(({ text, x, y, right }) => ({ text, number: px(getComputedStyle(top(x, y)).color), gutter: fill(top(x, y)), row: fill(top(right, y)) }))
}`
const WASHED = `() => {
  const roots = [document]; for (let i = 0; i < roots.length; i++) for (const e of roots[i].querySelectorAll("*")) if (e.shadowRoot) roots.push(e.shadowRoot)
  const px = (c) => { const k = new OffscreenCanvas(1, 1).getContext("2d"); k.fillStyle = c; k.fillRect(0, 0, 1, 1); return [...k.getImageData(0, 0, 1, 1).data] }
  const boxes = [], letters = []
  for (const root of roots) {
    for (const e of root.querySelectorAll("*")) {
      const c = getComputedStyle(e).backgroundColor
      if (/, 0\\)$|transparent/.test(c)) continue
      const color = px(c); if (color[3] < 20 || color[3] > 80) continue
      for (const b of e.getClientRects()) if (b.width > 2 && b.width < 500 && b.height < 25 && b.left > 400) boxes.push({ l: b.left, r: b.right, t: b.top, b: b.bottom, color: color[0] > color[1] ? "deleted" : "added", alpha: color[3] })
    }
  }
  for (const root of roots) {
    const walk = document.createTreeWalker(root === document ? document.body : root, NodeFilter.SHOW_TEXT)
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const range = document.createRange(); range.selectNodeContents(node)
      const all = range.getBoundingClientRect()
      if (!boxes.some((b) => all.left < b.r && all.right > b.l && all.top < b.b && all.bottom > b.t)) continue
      for (let i = 0; i < node.length; i++) {
        range.setStart(node, i); range.setEnd(node, i + 1)
        const at = range.getBoundingClientRect(), x = (at.left + at.right) / 2, y = (at.top + at.bottom) / 2
        const box = boxes.find((b) => x > b.l && x < b.r && y > b.t && y < b.b)
        if (box) letters.push({ text: node.data[i], x, y: Math.round(y), color: box.color, alpha: box.alpha })
      }
    }
  }
  letters.sort((a, b) => Math.abs(a.y - b.y) > 5 ? a.y - b.y : a.x - b.x)
  const out = []
  for (const one of letters) { const last = out.at(-1); if (last && Math.abs(last.y - one.y) < 6 && one.x - last.x < 9 && last.color === one.color) { last.text += one.text; last.x = one.x } else out.push({ ...one }) }
  return out
}`
const both = (scenario) => ["dark", "light"].map((theme) => ({ expectedConsole, ...scenario, theme, name: `${scenario.name} ${theme}` }))
export const scenarios = [
  ...NAMES.flatMap(([name, path], at) => both({ name, height: 1700,
    setup: async ({ state, sessions, net }) => {
      const body = await (await fetch(`http://127.0.0.1:${state.server}/api/session/${sessions.main}/message`)).json()
      const step = body.data.filter((m) => m.type === "assistant" && m.content?.some((c) => c.type === "tool")).sort((a, b) => b.time.created - a.time.created)[0]
      const tool = step.content.find((c) => c.type === "tool")
      step.content = [ROWS[at], ROWS.at(-1)].map(([name, input, files, extra], i) => ({ ...structuredClone(tool), id: "call_" + i, name, state: { ...tool.state, status: "completed", input, content: [], result: undefined, metadata: extra ?? (files ? { files } : {}), structured: extra ?? (files ? { files } : {}) } }))
      await net.fault({ match: `/session/${sessions.main}/message`, method: "GET", status: 200, body })
    },
    run: async (side, ctx) => {
      const t = tools(side, ctx, 1700); await side.waitText("Changed", { timeoutMs: 30000 }); await ctx.wait(2000)
      const visible = async () => (await t.titles()).length
      await t.group()
      ctx.note("rows", await visible())
      await t.open(name, path)
      const labelled = (re) => side.evaluate(`(() => {
        const roots = [document]; for (let i = 0; i < roots.length; i++) for (const e of roots[i].querySelectorAll("*")) if (e.shadowRoot) roots.push(e.shadowRoot)
        return roots.flatMap((r) => [...r.querySelectorAll("[aria-label]")]).map((e) => ({ label: e.getAttribute("aria-label"), b: e.getBoundingClientRect() }))
          .filter(({ label, b }) => ${re}.test(label) && b.width > 0 && b.left > 285 && b.left < 1090).map(({ label, b }) => ({ label, x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) }))
      })()`)
      const toggle = (await labelled("/side.by.side/i"))[0]
      if (!toggle) throw Error("no layout button")
      await side.click(toggle); await ctx.wait(2500); await side.away(); await ctx.wait(500); await ctx.shot("side by side")
      const row = await t.row(path), next = (await t.titles()).find(({ y }) => y > row.y + 20)
      ctx.note("split height", next ? next.y - row.y - 32 : null)
      const cells = (await t.words()).filter(({ y }) => y > row.y + 14 && (!next || y < next.y - 6)).sort((a, b) => Math.abs(a.y - b.y) < 9 ? a.x - b.x : a.y - b.y)
      const rows = []
      for (const one of cells) { const last = rows.at(-1); if (last && Math.abs(last.y - one.y) < 9) last.all.push(one); else rows.push({ y: one.y, all: [one] }) }
      ctx.note("split rows", rows.map(({ all }) => [all.filter(({ x }) => x < 720), all.filter(({ x }) => x >= 720)].map((half) => half.map(({ text }) => text).join("").replace(/\s/g, "")).join(" | ")))
      const numbers = cells.filter(({ text, x }) => /^\d+$/.test(text) && (x < 420 || (x > 715 && x < 765)))
      ctx.note("split colors", await side.evaluate(`(${TINTS})(${JSON.stringify(numbers.map(({ text, x, y, w, h }) => ({ text, x: x + w / 2, y: y + h / 2, right: x + w + 280 })))})`))
      const washed = await side.evaluate(`(${WASHED})()`)
      ctx.note("washed words", washed.map(({ text, color }) => `${color} ${text.trim()}`)); ctx.note("washed strength", [...new Set(washed.map(({ alpha }) => alpha))])
      const diff = (await labelled("/^Open file diff$/i"))[0]
      if (!diff) throw Error("no diff button")
      await side.click(diff); await ctx.wait(3500); await side.away(); await ctx.wait(500); await ctx.shot("diff opened")
      ctx.note("opened diff", [...new Set((await side.texts()).filter(({ text, box }) => box.x > 700 && box.y < 200 && /words|Diff|Changes/.test(text)).map(({ text }) => text.trim()))].slice(0, 8))
    } })),
]
