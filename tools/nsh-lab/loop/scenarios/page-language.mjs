// The texts of the web page: a language chosen in Settings, kept over a reload, and English again. "early" starts the page before the engine is there.
const middle = ({ x, y, w, h }) => ({ x: Math.round(x + w / 2), y: Math.round(y + h / 2) })

// Known gaps of the page itself, not of its texts: the row for the phone keyboard and the dialog's hidden description.
const ONLY_REACT = /^(Follow browser|За браузером|Mobile keyboard behavior|Поведінка мобільної клавіатури|OpenChamber settings window\.|Вікно налаштувань OpenChamber\.)$/
const TEXTS = `(() => {
  const all = (root) => [...root.querySelectorAll("*")].flatMap((e) => [e, ...(e.shadowRoot ? all(e.shadowRoot) : [])])
  const inside = (e) => { for (let at = e; at; at = at.parentElement ?? at.getRootNode().host) if (at.getAttribute("role") === "dialog") return true; return false }
  const own = (e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join("").replace(/\\s+/g, " ").trim()
  return [...new Set(all(document).filter((e) => !e.matches("style, script") && e.getClientRects().length && inside(e)).map(own))].filter((text) => /\\p{L}{3}/u.test(text) && !${ONLY_REACT}.test(text)).sort()
})()`

const scenario = (name, surfaces) => ({ name, height: 1000, query: () => `?settings=appearance&page-dom=${surfaces}`, run: async (side, { note, shot, wait }) => {
  const settled = async () => { await wait(1500); await side.still() }
  const texts = () => side.evaluate(TEXTS)
  const choose = async (from, to) => {
    const at = async () => (await side.texts()).filter(({ text }) => text === from).at(-1)
    let shown = await at()
    for (let turn = 0; turn < 12 && (!shown || shown.box.y > 700 || shown.box.y < 200); turn++) {
      await side.wheel({ x: 460, y: 860 }, { y: shown && shown.box.y < 200 ? -240 : 240 }); await wait(400)
      shown = await at()
    }
    if (!shown || shown.box.y > 860) throw Error(`no ${from} on the page`)
    await side.click(middle(shown.box)); await wait(600)
    const option = (await side.texts()).filter(({ text }) => text === to).at(-1)
    if (!option) throw Error(`the list has no ${to}`)
    await side.click(middle(option.box)); await settled()
  }
  await side.waitText("Language", { timeoutMs: 30_000 }); await settled()
  await choose("English", "Ukrainian")
  note("after the choice", await texts()); await shot("chosen")
  await side.evaluate("location.reload()"); await wait(1500)
  await side.waitText("Українська", { timeoutMs: 30_000 }); await settled()
  note("after a reload", await texts())
  await choose("Українська", "англійська")
  note("English again", await texts()); await shot("English again")
} })

export const scenarios = [scenario("language", "settings"), scenario("language early", "shell,sidebar,settings")]
