// Start dictation is a Tab stop; the option buttons and key field of Classification providers stand as in React.
const focused = `(()=>{let a=document.activeElement;while(a?.shadowRoot?.activeElement)a=a.shadowRoot.activeElement;return (a?.getAttribute("aria-label")||a?.getAttribute("placeholder")||a?.textContent||a?.tagName||"").trim().slice(0,30)})()`
const each = (test, out) => `(()=>{const found=[];const walk=(n)=>{for(const e of n.querySelectorAll("*")){if(e.shadowRoot)walk(e.shadowRoot);if(window.__kit.shown(e)&&(${test})){const r=e.getBoundingClientRect();found.push(${out})}}};walk(document);return found})()`
export const scenarios = [
  { name: "dictation", width: 1600, height: 1000, run: async (side, { note, shot, wait }) => {
    await side.wait({ label: "Start dictation" }, { timeoutMs: 40_000 }); await wait(4000)
    await side.click({ label: "Choose sections" }); await wait(600); await side.press("Escape"); await wait(600)
    const stops = []
    for (let step = 0; step < 14 && stops.at(-1) !== "Start dictation"; step++) { await side.press("Tab", ["shift"]); await wait(150); stops.push(await side.evaluate(focused)) }
    console.log("stops", JSON.stringify(stops))
    note("on dictation", stops.at(-1) === "Start dictation"); await wait(600)
    const middle = ({ box }) => box.y + box.h / 2
    const hint = (await side.texts()).find(({ text }) => text.trim().startsWith("Start dictation"))
    const button = (await side.controls()).find(({ label }) => label === "Start dictation")
    if (!hint || !button) throw new Error("the hint or the button of Start dictation is missing")
    note("hint stands clear of the button", middle(button) - middle(hint) > 31); await shot("focus")
  } },
  { name: "classification", height: 1300, run: async (side, { note, shot, state, wait }) => {
    await side.open(state, `?session=${state.sessions.main}&settings=providers`)
    await side.wait({ contains: "Classification providers" }, { timeoutMs: 30_000 }); await wait(1500)
    await side.click({ contains: "Classification providers" })
    await side.wait({ contains: "Open OpenRouter" }, { timeoutMs: 30_000 }); await wait(2000)
    // Down the page in steps of 4 px: one row rounds to the next pixel in NSH.
    note("radios", await side.evaluate(each(`e.getAttribute("role")==="radio"`, `[Math.round(r.x),Math.floor(r.y/4)]`)))
    note("buttons", (await side.texts()).filter(({ text }) => text.trim() === "Save").map(({ box }) => Math.round(box.x))); await shot("page")
  } },
]
