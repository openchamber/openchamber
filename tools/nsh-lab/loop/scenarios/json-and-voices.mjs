// Files the markdown and JSON views draw, and the menu of a speech server with over a hundred voices.
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const LONG_LINE = `const message = "${"a sentence that never ends ".repeat(12)}"`
const FILES = {
  "loop/tree.json": JSON.stringify({ name: "nightly", passed: true, runs: Array.from({ length: 60 }, (_, index) => `run ${index + 1}`) }),
  "loop/diff.md": `# Diff\n\n\`\`\`diff\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,2 +1,2 @@\n const kept = 1\n-const message = ""\n+${LONG_LINE}\n\`\`\`\n\nAfter the diff.\n`,
}

const places = async (side, wanted) => (await side.texts()).filter(({ text }) => wanted(text?.trim() ?? "")).map(({ text, box }) => [text.trim(), Math.round(box.x), Math.round(box.y), Math.round(box.height ?? box.h)])

const file = (name, path, wanted) => ({
  name,
  setup: ({ state }) => {
    mkdirSync(join(state.project, "loop"), { recursive: true })
    writeFileSync(join(state.project, path), FILES[path])
  },
  query: ({ state }) => `?session=${state.sessions.main}`,
  run: async (side, { note, shot, wait }) => {
    await side.waitText("виправ у retry.ts", { timeoutMs: 30_000 }); await wait(1000)
    await shot("start")
    await side.click({ label: "Files" }); await wait(1500)
    await shot("panel")
    await side.click({ text: "loop" }); await wait(800)
    await side.click({ text: path.slice(5) }); await wait(2500)
    await shot("file")
    const read = async () => (await side.texts()).filter(({ text, box }) => box.x > 700 && wanted(text?.trim() ?? "")).map(({ text, box }) => [text.trim(), box.x.toFixed(1), box.y.toFixed(1)])
    let found = await read()
    for (let tries = 0; found.length === 0 && tries < 25; tries += 1) {
      await wait(1000)
      found = await read()
    }
    if (found.length === 0) throw Error("the file did not open")
    note("texts", found)
  },
})

export const scenarios = [
  file("json file", "loop/tree.json", (text) => /nightly|passed|^"run/.test(text)),
  file("diff in markdown", "loop/diff.md", (text) => /^(Diff|After the diff\.)$|kept/.test(text)),
  { name: "voice menu", setup: async ({ net }) => {
      await net.fault({ match: "/api/tts/voices", status: 200, body: { voices: Array.from({ length: 130 }, (_, index) => `voice_${String(index + 1).padStart(3, "0")}`) } })
    },
    run: async (side, { kind, note, shot, state, wait }) => {
      await side.waitText("Issues and PRs", { timeoutMs: 30_000 })
      await side.evaluate(`localStorage.setItem("voiceProvider","openai-compatible");localStorage.setItem("openaiCompatibleUrl","http://127.0.0.1:9/v1");localStorage.setItem("openaiCompatibleVoice","voice_003");localStorage.setItem("showMessageTTSButtons","true")`)
      await side.open(state, "?settings=voice"); await wait(2500)
      await shot("page")
      // NSH still has the earlier Voice page, where the menu is further down.
      if (kind !== "react") { await side.wheel({ text: "Fix misheard words" }, { y: 900 }); await wait(500) }
      await shot("ready")
      await side.click({ text: "voice_003" }); await wait(800)
      const [custom] = await places(side, (text) => text.startsWith("Custom") && text !== "Custom")
      const rows = (await places(side, (text) => /^voice_\d/.test(text))).filter(([text], index, all) => text !== "voice_003" || all.findIndex(([other]) => other === "voice_002") < index)
      note("row pitch", rows[1][2] - rows[0][2]); note("first voice to Custom", custom[2] - rows[0][2])
      await shot("menu")
    } },
]
