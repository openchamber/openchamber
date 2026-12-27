// Where the composer's @, $, #, / and emoji lists open in Arabic: at the start of the text and after words.
const FIELD = { react: { sel: ".cm-content" }, nsh: { sel: "textarea, [data-testid=composer-input], [role=textbox][contenteditable], [contenteditable=plaintext-only]" } }
const list = (bottom) => `(()=>{const found=[];const walk=(root)=>{for(const e of root.querySelectorAll("*")){if(e.shadowRoot)walk(e.shadowRoot);const b=e.getBoundingClientRect();if([560,420,280].some((w)=>Math.abs(b.width-w)<1)&&b.height>30&&b.bottom<=${bottom}&&b.height<270&&(b.width>281||(b.left>300&&b.right<innerWidth-285))&&getComputedStyle(e).visibility!=="hidden")found.push([Math.round(b.left),Math.round(b.width)])}};walk(document);return found.at(-1)??null})()`
const TEXTS = [
  ["mention at the start", "@"], ["mention typed at the start", "@pack"],
  ["mention after Arabic", "مرحبا بك هنا @"], ["mention typed after Arabic", "مرحبا بك هنا @pack"],
  ["mention after Latin", "check the file @"], ["mention far along", "مرحبا بك هنا في هذا المشروع الجديد مع كل الملفات والإعدادات التي نحتاجها اليوم @"],
  ["skill after Arabic", "مرحبا بك هنا $"], ["snippet after Arabic", "مرحبا بك هنا #"], ["emoji after Arabic", "مرحبا بك هنا :smile"], ["emoji after Latin", "nice :smile"], ["command", "/"],
]
export const scenarios = [["wide", 1600, "ar"], ["window", 1280, "ar"], ["English app", 1600, "en"]].map(([name, width, locale]) => ({ name, width, height: 900, locale, run: async (side, { note, wait, shot, kind }) => {
  const field = FIELD[kind === "react" ? "react" : "nsh"]
  await side.wait(field, { timeoutMs: 30_000 }); await wait(4000)
  const at = (await side.find(field)).at(-1)
  await side.click({ x: at.x + at.w / 2, y: at.y + 10 }); await wait(400)
  for (const [label, text] of TEXTS) {
    await side.type(text); await wait(1500)
    note(label, await side.evaluate(list(at.y)))
    await shot(label.replaceAll(" ", "-"))
    await side.press("Escape"); await side.press("a", ["ctrl"]); await side.press("Backspace"); await wait(400)
  }
} }))
