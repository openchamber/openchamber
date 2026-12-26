// Settings > Usage: the credentials forms of exe.dev, Cursor and ZenMux, in English and Arabic, on a wide and a narrow screen.
const WORDS = { "en-US": { settings: "Settings", search: "Search settings", usage: "Usage" }, ar: { settings: "الإعدادات", search: "البحث في الإعدادات", usage: "الاستخدام" } }
const measure = (name) => `(()=>{
  const all=(n,o=[])=>{for(const e of n.querySelectorAll("*")){o.push(e);if(e.shadowRoot)all(e.shadowRoot,o)}if(n.shadowRoot)all(n.shadowRoot,o);return o}
  const up=(e)=>e.parentElement??e.getRootNode().host??null, r=Math.round
  const nodes=(e)=>[...e.childNodes].filter((c)=>c.nodeType===3&&c.data.replace(/[\\u200b\\u2060]/g,"").trim())
  const own=(e)=>nodes(e).map((c)=>c.data).join("").trim()
  const input=all(document).find((e)=>e.matches("input[type=password],input,textarea")&&e.getBoundingClientRect().width&&${JSON.stringify(name)}&&(e.type==="password"||/font-mono/.test(e.className))); if(!input) return null
  let root=input; while(root&&!all(root).some((e)=>own(e)===${JSON.stringify(name)}&&+getComputedStyle(e).fontWeight>=500&&!e.closest("button"))) root=up(root); if(!root) return null
  const els=all(root), title=els.find((e)=>own(e)===${JSON.stringify(name)}&&+getComputedStyle(e).fontWeight>=500), g=document.createRange()
  const O=root.getBoundingClientRect(); const out={form:[r(O.width),r(O.bottom)-r(O.y)],texts:[],fields:[],buttons:[]}
  for(const e of els){const b=e.getBoundingClientRect(); if(!b.width) continue
    if(e.tagName==="INPUT"){const q=e.getBoundingClientRect();out.fields.push([r(q.y+q.height/2)-r(O.y),e.placeholder,getComputedStyle(e).fontSize,e.type])}
    if((e.tagName==="BUTTON"||e.getAttribute("role")==="button")&&!/, 0\\)$|^transparent$/.test(getComputedStyle(e).backgroundColor))out.buttons.push([e.textContent.trim(),r(b.y)-r(O.y),r(b.bottom)-r(b.y)])
    const lines=[]; for(const c of nodes(e)){for(const m of c.data.matchAll(/\\S+/g)){g.setStart(c,m.index);g.setEnd(c,m.index+m[0].length);const q=g.getClientRects()[0];if(!q)continue;const mid=q.y+q.height/2;const l=lines.find((x)=>Math.abs(x.mid-mid)<6);l?l.words.push(m[0]):lines.push({mid,words:[m[0]]})}}
    if(lines.length)out.texts.push(...lines.map((l)=>[l.words.join(" "),l.mid-O.y,getComputedStyle(e).fontSize]))}
  const code=els.filter((e)=>/^ssh exe/.test(e.textContent)).map((e)=>({b:e.getBoundingClientRect(),c:getComputedStyle(e).backgroundColor})).find((x)=>!/, 0\\)$|^transparent$/.test(x.c))
  out.command=code?[r(code.b.x-O.x),r(code.b.y)-r(O.y),r(code.b.width),r(code.b.bottom)-r(code.b.y)]:null
  // Where each row of the command ends, letter by letter.
  const cells=[]; for(const e of els)for(const c of nodes(e)){if(!/mono/i.test(getComputedStyle(e).fontFamily)||e.closest("input,textarea"))continue;for(let i=0;i<c.length;i++){g.setStart(c,i);g.setEnd(c,i+1);const q=g.getClientRects()[0];if(q&&c.data[i].trim()&&c.data[i]!=="\\u200b")cells.push([q.y+q.height/2,q.x,c.data[i]])}}
  const rows=[]; for(const [y,x,letter] of cells){const row=rows.find((one)=>Math.abs(one.y-y)<6);row?row.all.push([x,letter]):rows.push({y,all:[[x,letter]]})}
  out.rows=rows.sort((a,b)=>a.y-b.y).map(({all})=>all.sort((a,b)=>a[0]-b[0]).map((one)=>one[1]).join(""))
  // NSH cuts a line of mixed scripts into its runs, so the rows are counted by height and not by element.
  const heights=[]; for(const e of els)for(const c of nodes(e)){g.selectNodeContents(c);for(const q of g.getClientRects()){const y=q.y+q.height/2;if(q.width&&!heights.some((one)=>Math.abs(one-y)<6))heights.push(y)}}
  out.sizes=[...new Set(out.texts.map((one)=>one[2]))].sort(); out.texts=heights.length
  return out})()`
const make = (locale, theme, size, narrow) => ({ name: `${locale.slice(0, 2)}-${size.width}-${theme}`, locale, theme, ...size,
  setup: async ({ net }) => {
    await net.fault({ match: "/api/quota/credentials/exe-dev", method: "GET", status: 200, body: { configured: false } })
    await net.fault({ match: "/api/quota/credentials/cursor", method: "GET", status: 200, body: { configured: false } })
    await net.fault({ match: "/api/quota/credentials/zenmux", method: "GET", status: 200, body: { configured: false } })
  },
  run: async (side, { note, shot, wait }) => {
    const w = WORDS[locale]
    const seen = async (name, spec, tries = 60) => { for (let i = 0; i < tries; i++) { const found = (await side.find(spec)).filter((b) => b.w > 0); if (found.length) return found; await wait(500) } await shot("missing-" + name); throw Error(`no ${name}`) }
    await wait(5000)
    if (narrow && !(await side.find({ label: w.settings })).length) { const open = (await side.controls()).find((c) => /sidebar|sessions|الشريط|الجلسات/i.test(c.label ?? "")); await shot("start"); if (open) { await side.click({ x: open.box.x + open.box.w / 2, y: open.box.y + open.box.h / 2 }); await wait(1500) } }
    await seen("settings", { label: w.settings }); await side.click({ label: w.settings }); await wait(2000); await shot("settings")
    await seen("usage", { text: w.usage }); await side.click({ text: w.usage }); await wait(2500); await shot("usage")
    for (const [name, key] of [["exe.dev", "exe"], ["Cursor", "cursor"], ["ZenMux", "zenmux"]]) {
      await seen(key, { text: name }); await side.click({ text: name }); await wait(1800)
      const m = await side.evaluate(measure(name)); await shot(key)
      if (!m) { note(key, "no form"); continue }
      for (const [k, v] of Object.entries(m)) note(`${key} ${k}`, v)
      if (narrow) { await side.click({ x: locale === "ar" ? 332 : 28, y: 28 }); await wait(1500) }
    }
  } })
const wide = { width: 1454, height: 1800 }, phone = { width: 360, height: 1800, touch: true }
export const scenarios = [make("en-US", "light", wide), make("ar", "dark", wide), make("en-US", "light", phone, true), make("ar", "dark", phone, true)]
