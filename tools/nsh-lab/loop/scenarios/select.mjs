// Choosing several chats in the sidebar.
const T = { first: "Лічильник непрочитаних", mig: "Міграція налаштувань", side: "Sidebar: keep the scroll" }
const row = async (side, text) => { const at = (await side.find({ contains: text })).filter(({ x }) => x < 280).sort((a, b) => a.y - b.y)[0]; if (!at) throw new Error(`no row ${text}`); return { x: at.x + 15, y: at.cy } }
const press = (side, point, shift) => side.click(point, { modifiers: shift ? ["shift"] : [] })
export const scenarios = [{ name: "select", run: async (side, { note, shot, wait }) => {
  const bar = async (name) => { await wait(500); note(name, [(await side.texts()).filter(({ text, box }) => box.x < 290 && /selected/i.test(text)).map(({ text }) => text.trim()).join(), (await side.controls()).filter(({ label, box }) => box.x < 290 && /^(Archive|Delete|Move|Remove|Mark|Restore|Exit|Clear|Cancel)/.test(label ?? "")).map(({ label, disabled }) => label + (disabled ? " off" : "")).sort()]); await shot(name) }
  await side.waitText("Issues and PRs", { timeoutMs: 30_000 }); await wait(1500)
  await side.click({ label: "Display mode" }); await wait(500); await side.click({ text: "Select sessions" }); await bar("mode")
  await press(side, await row(side, T.side)); await bar("one")
  await press(side, await row(side, T.first), 8); await bar("shift range")
  await press(side, await row(side, T.mig)); await bar("one less")
  await side.press("a", ["ctrl"]); await bar("all")
  await side.press("Escape"); await bar("escape")
} }, { name: "archive", run: async (side, { note, shot, wait }) => {
  await side.waitText("Issues and PRs", { timeoutMs: 30_000 }); await wait(1500)
  await side.click({ label: "Display mode" }); await wait(500); await side.click({ text: "Select sessions" }); await wait(500)
  await press(side, await row(side, T.side)); await press(side, await row(side, T.mig)); await wait(400)
  await side.press("Backspace", ["ctrl"]); await wait(900); await shot("confirm")
  note("question", (await side.texts()).filter(({ box }) => box.x > 400 && box.x < 1050 && box.y > 250 && box.y < 600).map(({ text }) => text).filter((text) => /rchive|Cancel|session/.test(text)))
  const yes = (await side.find({ text: "Archive" })).filter(({ x }) => x > 400).pop(); if (yes) await press(side, { x: yes.cx, y: yes.cy })
  await wait(2500); await shot("done")
  note("left", (await side.texts()).filter(({ box, text }) => box.x < 60 && box.y > 450 && Object.values(T).some((name) => text.startsWith(name))).map(({ text }) => text.slice(0, 12)))
} }]
