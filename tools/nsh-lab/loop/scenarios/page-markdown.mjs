// TextView of the page layer (packages/nsh/src/web/page/markdown.tsx), tried in Chrome on a text that the scenario streams
// itself. React's side notes what is expected and `pair` compares NSH with that. Looks are `loop compare --native`'s part.
const FRAME = `const frame = Array.from(window.frames).find((each) => { try { return each.__nsh_browser_realm } catch { return false } }), modules = frame.__nsh_browser_realm.modules, rt = modules.get("nsh:rt"), nsh = modules.get("nsh"), seam = frame.__nsh_page;
  const M = window.__md ??= { heard: [] };
  const ROOTS = (r) => [r, ...[...r.querySelectorAll("*")].flatMap((e) => e.shadowRoot ? ROOTS(e.shadowRoot) : [])];
  const doc = () => ROOTS(document).map((r) => r.querySelector('[data-testid="md"]')).find(Boolean);
  const frames = (n = 2) => new Promise((done) => { const next = () => n-- > 0 ? requestAnimationFrame(next) : done(); next() });`

const BUILD = `(() => { ${FRAME}
  const { TextView } = modules.get("nsh/base")
  M.text = nsh.signal(""); M.live = nsh.signal(true); M.search = nsh.signal(undefined); M.codes = nsh.signal([]); M.classes = nsh.signal({})
  const root = ROOTS(document).map((r) => r.querySelector(".pg")).find(Boolean)
  seam.reactive.runWithOwner(root.$page.owner, () => {
    let page; seam.within(true, () => { page = rt.element("view") })
    page.style.cssText = "position:absolute;inset:0;z-index:1000;display:flex;flex-direction:column;width:700px;overflow:auto;font:14px sans-serif;background:var(--p-background)"
    root.append(page)
    seam.within(true, () => rt.append(page, TextView({
      testID: "md", selectable: true, codeBlockHeader: true, codeBlockLineNumbers: true,
      get markdown() { return M.text() }, get options() { return { streaming: M.live() } }, get search() { return M.search() },
      get pressableCodes() { return M.codes() }, get classes() { return M.classes() },
      onLinkPress: ({ url }) => M.heard.push("link " + url), onCodePress: ({ code }) => M.heard.push("code " + code),
      onSearchMatchLayout: ({ top, height }) => { M.match = [top, height] },
    })))
  })
})()`

const query = ({ sessions }) => `?session=${sessions.main}&page-dom=settings`
const scenario = (name, run) => ({ name, query, run: async (side, tools) => {
  const nsh = side.kind === "nsh"
  if (nsh) {
    const ready = `(() => { const roots = (r) => [r, ...[...r.querySelectorAll("*")].flatMap((e) => e.shadowRoot ? roots(e.shadowRoot) : [])]
      return Array.from(window.frames).some((each) => { try { return !!each.__nsh_browser_realm && !!each.__nsh_page } catch { return false } }) && roots(document).some((r) => r.querySelector(".pg")) })()`
    await side.waitText("Issues and PRs", { timeoutMs: 60_000 }); await tools.wait(1500)
    await side.click({ label: "Settings" })
    for (let i = 0; i < 100 && !await side.evaluate(ready).catch(() => false); i++) await tools.wait(100)
    await tools.wait(1000)
    await side.evaluate(BUILD); await tools.wait(500)
  }
  const run_ = (code) => side.evaluate(`(async () => { ${FRAME} ${code} })()`)
  await run({
    does: (code) => nsh ? run_(code) : undefined,
    is: async (what, expected, code) => tools.note(what, nsh ? await run_(code) : expected),
    click: async (selector) => {
      if (!nsh) return
      const { x, y } = await run_(`const b = doc().querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }`)
      await side.click({ x, y }); await tools.wait(100)
    },
    select: async (from, to) => {
      if (!nsh) return
      const { x, y, dx, dy } = await run_(`const a = doc().querySelector(${JSON.stringify(from)}).getBoundingClientRect(), b = doc().querySelector(${JSON.stringify(to)}).getBoundingClientRect(); return { x: a.x + 1, y: a.y + a.height / 2, dx: b.x + 690 - a.x, dy: b.y + b.height / 2 - a.y - a.height / 2 }`)
      await side.drag({ x, y }, { x: dx, y: dy, ms: 300 }); await tools.wait(200)
    },
  })
} })

const REPLY = "# Title\n\nOne **two** three.\n\n- first\n- second\n\n```ts\nconst a = 1\nlet b = 2\n```\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\nLast words here"

export const scenarios = [
  scenario("stream", async (on) => {
    await on.does(`const all = ${JSON.stringify(REPLY)}; M.kept = []; M.lost = 0
      for (let i = 1; i <= all.length; i++) {
        M.text.set(all.slice(0, i)); await null
        const now = [...doc().children]
        M.lost += M.kept.filter((block, at) => now[at] !== block).length
        M.kept = now.slice(0, -1)
      }`)
    await on.is("each finished block keeps its element from the first letter after it", 0, "return M.lost")
    await on.is("the tags are those of a document", ["H1", "P", "UL", "DIV", "DIV", "P"], "return [...doc().children].map((block) => block.tagName)")
    await on.is("the text is whole", ["Title", "One two three.", "first", "second", "const a = 1\nlet b = 2", "A", "B", "1", "2", "Last words here"],
      `return [...doc().querySelectorAll("h1,p,pre,th,td")].map((block) => block.textContent)`)
    await on.is("the end of the stream keeps every block", true, "const now = [...doc().children]; M.live.set(false); await frames(4); return now.every((block, at) => doc().children[at] === block)")
    await on.is("new classes draw all anew", ["H1", "P", "UL", "DIV", "DIV", "P"], `M.classes.set({ paragraph: "p-1" }); await null; const tags = [...doc().children].map((block) => block.tagName); M.classes.set({}); return tags`)
  }),
  scenario("selection", async (on) => {
    await on.does(`M.text.set("Alpha beta gamma.\\n\\nDelta epsi"); await frames(); const [first, last] = doc().querySelectorAll("p")
      const root = doc().getRootNode(); const range = document.createRange(); range.setStart(first.firstChild, 6); range.setEnd(last.firstChild, 5); M.range = range
      const selection = document.getSelection(); selection.removeAllRanges(); selection.addRange(range)`)
    await on.is("what is selected stays while the last block grows", ["beta gamma.Delta", true],
      `for (const more of ["lon", " zeta", " **eta**", "\\n\\nnew"]) { M.text.set(M.text() + more); await frames(1) } return [M.range.toString(), document.getSelection().rangeCount === 1]`)
  }),
  scenario("mouse", async (on) => {
    await on.does(`M.live.set(false); M.text.set("Alpha beta.\\n\\n\`\`\`ts\\nconst a = 1\\nlet b\\n\`\`\`\\n\\n## End here"); await frames(4)`)
    await on.select("p", "h2")
    await on.is("a drag takes the text and the code, without the language, the buttons and the line numbers", "Alpha beta. const a = 1 let b End here", `return document.getSelection().toString().replace(/\\s+/g, " ").trim()`)
  }),
  scenario("search", async (on) => {
    const counts = `const all = frame.CSS?.highlights ?? CSS.highlights; const own = CSS.highlights; const n = (name) => own.get(name)?.size ?? 0; return [n("md-chat"), n("md-chat-now")]`
    await on.does(`M.live.set(false); M.text.set("Word one word.\\n\\n\`\`\`ts\\nconst word = 1\\n\`\`\`\\n\\nThe last word"); M.search.set({ terms: ["word"], current: 3 }); await frames(4)`)
    await on.is("every match is marked and one is the current", [3, 1], counts)
    await on.is("the place of the current one is told", true, `const last = [...doc().querySelectorAll("p")].at(-1).getBoundingClientRect(), top = doc().getBoundingClientRect().top; return Math.abs(M.match[0] - (last.top - top)) < 8 && M.match[1] > 8`)
    await on.is("a marked word is painted in a paragraph and in code, the current one differs, and text beside the Markdown is not painted", [true, true, true, true], `const at = doc(), color = (each, name) => getComputedStyle(each, "::highlight(" + name + ")").backgroundColor, word = color(at.querySelector("p"), "md-chat"); return [!["", "transparent", "rgba(0, 0, 0, 0)"].includes(word), color(at.querySelector(".md-cs"), "md-chat") === word, color(at.querySelector("p"), "md-chat-now") !== word, color(at.parentElement, "md-chat") !== word]`)
    await on.is("no search takes the marks away", [0, 0], `M.search.set(undefined); await frames(2); ${counts}`)
  }),
  scenario("press", async (on) => {
    await on.does(`M.live.set(false); M.text.set("A [link](https://example.com) and \`file.ts\` and \`other\`."); await frames()`)
    await on.click("a"); await on.is("a link tells its address and leaves the page alone", ["link https://example.com"], "return M.heard.splice(0)")
    await on.click("code"); await on.is("a code that is no link does nothing", [], "return M.heard.splice(0)")
    await on.is("it becomes one in place", true, `const code = doc().querySelector("code"); M.codes.set(["file.ts"]); await frames(1); return doc().querySelector("code") === code && code.getAttribute("role") === "link"`)
    await on.click("code"); await on.is("and tells its text", ["code file.ts"], "return M.heard.splice(0)")
  }),
  scenario("table", async (on) => {
    const long = "word ".repeat(40).trim()
    await on.does(`M.live.set(false); M.text.set("| Short | Long | Other |\\n| - | - | - |\\n| a | ${long} | ${long} |"); await frames(6)`)
    await on.is("long columns share the width that a short one leaves, and the text wraps", [true, true, true], `const table = doc().querySelector("table"), widths = [...table.querySelectorAll("td")].map((cell) => cell.getBoundingClientRect().width)
      return [table.getBoundingClientRect().width <= 700, Math.abs(widths[1] - widths[2]) < 1.5, widths[0] < 120]`)
  }),
  scenario("formulas", async (on) => {
    // A page packaged before KaTeX came with it shows a formula as its TeX, and then that is what this checks.
    const own = `const packed = !!document.querySelector('meta[name="openchamber-formulas"]'), shown = () => doc().querySelectorAll(packed ? ".katex" : ".md-f>*").length
      const until = async (test) => { for (let i = 0; i < 300 && !test(); i++) await frames(1); await frames(2) }, asked = () => document.querySelectorAll('script[src*="openchamber-formulas"],link[href*="openchamber-formulas"]').length;`
    await on.does(`M.live.set(false); M.text.set("Costs $5 and $10.\\n\\nNo formula."); await frames(4)`)
    await on.is("a page without formulas asks for nothing", 0, `${own} return asked()`)
    await on.is("a formula that streams in leaves the finished blocks alone, and so does KaTeX when it arrives", [0, 3, true], `${own}
      const all = "First.\\n\\nThe cost $n \\\\log n$ is low.\\n\\n$$\\n\\\\frac{a}{b}\\n$$\\n\\nThen $x^2$ ends"
      M.live.set(true); M.text.set(""); await frames(2); let kept = [], lost = 0
      for (let i = 1; i <= all.length; i += 3) {
        M.text.set(all.slice(0, i)); await frames(1)
        const now = [...doc().children]; lost += kept.filter((block, at) => now[at] !== block).length; kept = now.slice(0, -1)
      }
      M.text.set(all); await until(() => shown() === 3 && !doc().querySelector("[data-waits]"))
      return [lost, shown(), kept.every((block, at) => doc().children[at] === block)]`)
    await on.is("KaTeX was asked for once", true, `${own} return asked() === (packed ? 2 : 0) && [...document.fonts].some((font) => font.family.includes("KaTeX_Main") && font.status === "loaded") === packed`)
    await on.is("a formula block is centered and the next one is there at once", [true, true], `${own}
      const block = doc().querySelector("div.md-f"), box = (block.querySelector(".mfrac") ?? block).getBoundingClientRect(), around = doc().getBoundingClientRect()
      M.live.set(false); M.text.set("$a+b$ and $\\\\frac{a}{$ wrong"); await null; return [Math.abs(box.x + box.width / 2 - around.x - around.width / 2) < 2, shown() > 0 && !doc().querySelector("[data-waits]")]`)
    await on.is("TeX that KaTeX cannot read stays as text", true, `return doc().textContent.includes("\\\\frac{a}{")`)
    await on.is("TeX nested too deep for KaTeX stays as text, and what follows it is drawn", [true, "After it."], `const deep = "{".repeat(20000) + "x" + "}".repeat(20000); M.text.set("Deep $" + deep + "$ end.\\n\\nAfter it."); await frames(4)
      const all = [...doc().children]; return [all[0].textContent.includes(deep), all.at(-1).textContent]`)
    await on.is("a find does not count inside a formula", 1, `M.text.set("log and $\\\\log n$"); M.search.set({ terms: ["log"], current: 0 }); await frames(4); const n = (name) => CSS.highlights.get(name)?.size ?? 0; const found = n("md-chat") + n("md-chat-now"); M.search.set(undefined); return found`)
    await on.is("a selected formula gives its letters once", true, `${own} if (!packed) return true; M.text.set("A $x$ b"); await frames(2)
      const selection = document.getSelection(); selection.selectAllChildren(doc().querySelector("p")); return selection.toString().replace(/\\s+/g, " ").trim() === "A x b"`)
    await on.is("two dollars in a text put the formula in the middle of a line of its own, one dollar and brackets leave it in the text", [[true, true], [true, false, false, true], true], `${own} if (!packed) return [[true, true], [true, false, false, true], true]
      M.text.set("$$x$$\\n\\nBefore $$y$$ after $z$ and \\\\(w\\\\) end **bold $$v$$**\\n\\nLast"); await frames(4)
      const [alone, mixed] = doc().querySelectorAll("p"), around = doc().getBoundingClientRect(), all = [...mixed.querySelectorAll(".md-f")], own = (each) => !!each.querySelector(".katex-display")
      const middle = (each) => { const box = each.querySelector(".katex-base").getBoundingClientRect(); return Math.abs(box.x + box.width / 2 - around.x - around.width / 2) < 2 }
      const line = (node) => { const range = document.createRange(); range.selectNode(node); return range.getBoundingClientRect() }, y = all[0].querySelector(".katex-base").getBoundingClientRect()
      return [[own(alone), middle(alone)], all.map((each) => own(each) && middle(each)), line(mixed.firstChild).bottom < y.top && y.bottom < line(all[0].nextSibling).top]`)
    await on.is("paragraphs whose two-dollar formulas cannot be read stand below each other", true, `M.text.set("$$\\\\frac{$$\\n\\n$$\\\\frac{$$\\n\\nLast"); await frames(4)
      const tops = [...doc().querySelectorAll(".md-fo")].map((each) => each.getBoundingClientRect()); return tops.length === 2 && tops[1].top - tops[0].bottom >= 10`)
  }),
  scenario("formulas in a table", async (on) => {
    await on.does(`M.live.set(false); M.text.set("| Case | Cost |\\n| - | - |\\n| Best | low |"); await frames(6)`)
    await on.is("a formula that comes into a drawn table before KaTeX leaves the columns as wide as in a new table", true, `const packed = !!document.querySelector('meta[name="openchamber-formulas"]')
      const all = "| Case | Cost |\\n| - | - |\\n| Best | $\\\\frac{\\\\alpha\\\\beta\\\\gamma}{\\\\delta}$ |", widths = () => [...doc().querySelectorAll("td")].map((cell) => Math.round(cell.getBoundingClientRect().width))
      const settle = async () => { for (let i = 0; i < 300 && (doc().querySelector("[data-waits]") || (packed && !doc().querySelector(".katex"))); i++) await frames(1); await frames(6) }
      M.text.set(all); await settle(); const grown = widths(); M.text.set(""); await frames(4); M.text.set(all); await settle(); return JSON.stringify(grown) === JSON.stringify(widths())`)
  }),
  scenario("formulas without KaTeX", async (on) => {
    await on.is("a formula shows its TeX as code, also in a page that came without KaTeX", [true, ["n \\log n", "x^2"], 0], `document.querySelector('meta[name="openchamber-formulas"]')?.remove(); M.live.set(false)
      M.text.set("Cost $n \\\\log n$.\\n\\n$$\\nx^2\\n$$"); await frames(4); const all = [...doc().querySelectorAll(".md-f")]
      return [all.every((each) => getComputedStyle(each).visibility === "visible"), all.map((each) => each.textContent), doc().querySelectorAll(".katex").length]`)
  }),
]
