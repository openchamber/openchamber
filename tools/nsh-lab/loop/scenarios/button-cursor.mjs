// The pointer's look over buttons, tabs, menu rows, options and disabled controls, as the browser resolves it.
const CURSOR = (name) => `(()=>{const at=(x,y)=>{let e=document.elementFromPoint(x,y);while(e?.shadowRoot){const n=e.shadowRoot.elementFromPoint(x,y);if(!n||n===e)break;e=n}return e};const found=[];const walk=(n)=>{for(const e of n.querySelectorAll("*")){if(e.shadowRoot)walk(e.shadowRoot);if(!e.matches("button,a[href],[role]")||!window.__kit.shown(e))continue;const t=(e.getAttribute("aria-label")||e.textContent||"").replace(/[\\u200b\\u2066-\\u2069]/g,"").trim();if(t!==${JSON.stringify(name)})continue;const r=e.getBoundingClientRect();const u=at(r.x+r.width/2,r.y+r.height/2);let c=u;while(c&&c!==e)c=c.parentElement||c.getRootNode().host;if(u&&(c||e.disabled||e.getAttribute("aria-disabled")==="true"))found.push(getComputedStyle(u).cursor)}};walk(document);return found[0]??null})()`

export const scenarios = [{
  name: "cursor over controls", width: 1600, height: 1000,
  run: async (side, { wait, state, note }) => {
    const look = async (screen, names) => {
      for (const name of names) {
        const cursor = await side.evaluate(CURSOR(name))
        if (!cursor) throw new Error(`${screen}: no control named ${name}`)
        note(`${screen}: ${name}`, cursor === "default" ? "auto" : cursor)
      }
    }
    await side.wait({ label: "Start dictation" }, { timeoutMs: 40_000 }); await wait(4000)
    await look("chat", ["Start dictation", "Add attachment", "Send message", "Git", "Settings"])
    await side.click({ label: "Add attachment" }); await wait(1500)
    await look("attachment menu", ["Attach files"])
    await side.press("Escape"); await wait(800)
    await side.open(state, `?session=${state.sessions.main}&settings=appearance`); await wait(5000)
    await look("appearance", ["Select interface font", "Reset interface font"])
    await side.click({ label: "Select interface font" }); await wait(1500)
    await look("font list", ["Inter"])
  },
}]
