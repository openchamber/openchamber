// /btw with a question while the writes after the fork answer late: the session list then shows the fork before its
// question is sent, and the panel must still keep the question and the reply on screen. A reply cut by a dropped
// connection must go on to its end.
// lateForkWrites delays every PATCH of a session: the fork's btw marker, the parent's link and the fork's title. The
// late parent link makes the race, so a match on the rename alone would test a different one.
const FIELD = { react: { sel: ".cm-content" }, nsh: { sel: "textarea, [data-testid=composer-input], [role=textbox][contenteditable], [contenteditable=plaintext-only]" } }
const QUESTION = "Which file holds the retry pause?"
const STARTING = "Starting btw session"
const REPLY = /bytecode|Executing/
const sectionsEnded = (text) => text.split("Returning reverses the sequence").length - 1
const ask = async (side, kind, wait) => {
  const field = FIELD[kind === "react" ? "react" : "nsh"]
  await side.wait(field, { timeoutMs: 30_000 })
  await side.waitText("пауза між повторами", { timeoutMs: 30_000 })
  const at = (await side.find(field)).at(-1)
  const modelShown = async () => (await side.find({ text: "Claude Sonnet 5.5" })).some((model) => model.y > at.y)
  for (const end = Date.now() + 60_000; !(await modelShown()); await wait(100)) if (Date.now() > end) throw Error("The composer shows no model")
  await wait(1_000)
  await side.click({ x: at.x + 60, y: at.y + 10 })
  await wait(300)
  await side.type(`/btw ${QUESTION}`)
  await side.press("Enter")
}
const NOISE = /^\[event-pipeline\] stream failed (Error: Global message stream WebSocket closed|ClientError: Transport: (network error|Failed to fetch))|^Failed to load skills: .*the browser couldn't reach the server|^\[bootstrap\] environment initialization failed .*Location not found|^Failed to load providers: LocationPluginsNotReadyError/
const answered = async (side, kind, name, wait) => {
  const start = Date.now(), seen = []
  let shown = false
  while (!shown && Date.now() - start < 60_000) {
    const text = await side.text()
    const now = text.includes(STARTING) ? "starting" : text.includes(QUESTION) ? "question" : "neither"
    if (seen.at(-1) !== now) seen.push(now)
    shown = now === "question" && REPLY.test(text)
    await wait(50)
  }
  console.log(name, kind, shown ? `reply after ${Date.now() - start} ms` : "no reply", seen.join(" > "))
  return { shown, seen }
}
const make = (name, faults) => ({ name, expectedConsole: (message) => NOISE.test(message), run: async (side, { note, wait, kind, net, shot }) => {
  for (const fault of faults) await net.fault(fault)
  await ask(side, kind, wait)
  await side.waitText(STARTING, { timeoutMs: 30_000 })
  const { shown, seen } = await answered(side, kind, name, wait)
  note("after the start", seen.filter((state, index) => index > 0 || state !== "starting"))
  note("reply shown", shown)
  await shot("running")
} })
const reconnect = { name: "reconnect", expectedConsole: (message) => NOISE.test(message), run: async (side, { note, wait, kind, net, shot }) => {
  await ask(side, kind, wait)
  const sent = async () => (await net.log()).some(([, method, path]) => method === "POST" && path.endsWith("/prompt"))
  for (const end = Date.now() + 60_000; !(await sent()); await wait(50)) if (Date.now() > end) throw Error("The question was not sent")
  await side.waitText(QUESTION, { timeoutMs: 30_000 })
  await wait(700)
  const before = sectionsEnded(await side.text())
  note("reply unfinished at the cut", before < 3)
  note("stream cut", (await net.cut(1)).count > 0)
  const start = Date.now()
  let text = await side.text()
  while (sectionsEnded(text) < 3 && Date.now() - start < 60_000) { await wait(100); text = await side.text() }
  console.log("reconnect", kind, `sections ended ${before} > ${sectionsEnded(text)} in ${Date.now() - start} ms`)
  note("reply finished after the cut", sectionsEnded(text) >= 3)
  await wait(1_500)
  note("whole reply still shown", sectionsEnded(await side.text()) >= 3)
  await shot("reconnected")
} }
const lateForkWrites = { match: "/api/session/", method: "PATCH", delay: 600 }
export const scenarios = [
  make("start", []),
  make("late-rename", [lateForkWrites]),
  make("late-rename-and-prompt", [lateForkWrites, { match: "/prompt", method: "POST", delay: 1500 }]),
  reconnect,
]
