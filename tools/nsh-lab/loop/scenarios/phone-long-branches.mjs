// Phone: the branch list of New worktree with more than 200 branches, where NSH scrolls the rows itself. The last rows must show through the fade.
import { execFileSync } from "node:child_process"
const setup = async ({ state }) => {
  const git = (args, input) => execFileSync("git", ["-C", state.project, ...args], { input }).toString().trim()
  const head = git(["rev-parse", "HEAD"])
  git(["update-ref", "--stdin"], Array.from({ length: 230 }, (_, index) => `create refs/heads/topic-${String(index).padStart(3, "0")} ${head}\n`).join(""))
}
// The brightest point in a strip of the screen says whether words show there, whatever covers them.
const brightest = async (side, y, height) => {
  const { data } = await side.page.client.send("Page.captureScreenshot", { format: "png", clip: { x: 12, y, width: 120, height, scale: 1 } })
  return side.evaluate(`(async()=>{const i=new Image();i.src="data:image/png;base64,${data}";await i.decode();const c=document.createElement("canvas");c.width=i.width;c.height=i.height;const g=c.getContext("2d");g.drawImage(i,0,0);const d=g.getImageData(0,0,i.width,i.height).data;let m=0;for(let k=0;k<d.length;k+=4)m=Math.max(m,(d[k]+d[k+1]+d[k+2])/3);return m})()`)
}
const run = async (side, { note, shot, wait }) => {
  await side.wait({ label: "Open sessions and projects" }, { timeoutMs: 45_000 }); await wait(3500)
  await side.click({ label: "Open sessions and projects" }); await wait(1500)
  const seen = async (word) => (await side.texts()).find(({ text }) => text === word)
  // A press while the drawer still fills can miss, so each step repeats until its result shows.
  const until = async (word, press) => {
    for (let tries = 0; tries < 5; tries++) {
      await press()
      for (let i = 0; i < 12; i++) { await wait(250); if (await seen(word)) return }
    }
    throw Error(`"${word}" did not show`)
  }
  await until("Based on", () => side.click({ label: "New worktree" })); await wait(1500)
  await until("topic-000", async () => { const { box } = await seen("Based on"); await side.click({ x: box.x + 40, y: box.y + box.h / 2 + 31 }) })
  await wait(1500); await shot("list")
  const rows = (await side.texts()).filter(({ text, box }) => /^topic-\d+$/.test(text) && box.y > 0 && box.y + box.h < 806)
  const last = rows.sort((a, b) => a.box.y - b.box.y).at(-1)
  note("last whole row", last.text); note("its words show", await brightest(side, last.box.y, last.box.h) > 120)
}
export const scenarios = [{ name: "branches", theme: "dark", touch: true, width: 390, height: 844, setup, run }]
