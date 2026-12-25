const focused = (side) => side.evaluate(`(()=>{let e=document.activeElement;while(e?.shadowRoot?.activeElement)e=e.shadowRoot.activeElement;return e?.getAttribute("aria-label")??null})()`)
const buttons = async (side) => (await side.evaluate(`(()=>window.__kit.find({label:"More actions"}).map((e)=>{const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,w:r.width}}).filter((r)=>r.w>0&&r.y>60&&r.y<innerHeight-160))()`)).toSorted((a, b) => a.x - b.x)
const show = (name, width, height) => ({
  name, width, height, touch: true, theme: "dark",
  run: async (side, { note, shot, wait }) => {
    await side.waitText("retry.ts.", { timeoutMs: 60_000 }); await wait(4500); await side.away()
    const texts = await side.texts()
    const prompt = texts.filter(({ text }) => text.trim() === "Так, виправ у retry.ts.").at(-1)?.box
    const worked = texts.find(({ text, box }) => /^Worked/.test(text.trim()) && box.y > (prompt?.y ?? 0))?.box
    note("prompt and answer found", Boolean(prompt && worked))
    if (prompt && worked) note("answer under the prompt", Math.round((worked.y - prompt.y) / 2) * 2)
    for (const [kind, at] of width < 800 ? [["answer", 0]] : [["prompt", -1], ["answer", 0]]) {
      const more = (await buttons(side)).at(at)
      note(`${kind}: button`, Boolean(more))
      if (!more) continue
      await side.click({ x: more.x, y: more.y }); await wait(900)
      note(`${kind}: menu`, await side.count({ role: "dialog" }))
      await side.press("Escape"); await wait(900)
      note(`${kind}: menu after Escape`, await side.count({ role: "dialog" }))
      note(`${kind}: focus after Escape`, await focused(side))
      await shot(kind)
      await side.click({ x: more.x, y: more.y }); await wait(900)
      await side.click({ text: kind === "prompt" ? "Copy message" : "Copy answer" }); await wait(900)
      note(`${kind}: menu after a choice`, await side.count({ role: "dialog" }))
      note(`${kind}: focus after a choice`, await focused(side))
    }
  },
})
export const scenarios = [show("phone", 390, 844), show("tablet", 1024, 900)]
