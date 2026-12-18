#!/usr/bin/env node
/**
 * A deterministic model provider for streaming captures.
 *
 * A real model is a poor stimulus for a comparison: the same prompt returns a
 * different length at a different speed every time, and what a streamed
 * response costs depends on both. This server speaks the OpenAI-compatible
 * chat-completions protocol and always streams the same markdown document, at
 * the rate the requested model name asks for, so two captures differ only in
 * the application under test.
 *
 * OpenCode still does all of its real work. It receives provider chunks, turns
 * them into parts and deltas, and emits its usual event stream, so OpenChamber
 * sees exactly what it would see from a hosted model that happened to be this
 * fast.
 *
 * Model names select the speed: `stream-300cps` streams 300 characters per
 * second. Hosted models sit between roughly 100 and 1500. `code-300cps`
 * streams a different document at the same kind of rate: a short introduction
 * and one 240-line TypeScript block, because what a growing code fence costs
 * (highlighting, lexing) does not show in fences of five lines. `think-30s` stays
 * silent for thirty seconds and then answers in one word, which holds the app
 * in its "working" state with nothing streaming: the cost of the busy
 * indicator and of whatever else runs while an agent thinks or uses a tool.
 * `agent-20tools-300cps` behaves like an agent: twenty steps that each say a
 * line and call the `glob` tool, then the document. OpenCode runs the tools
 * for real, so the turn on screen carries twenty tool parts by the time the
 * answer streams, which is the shape a long agentic turn has and what the
 * cost of re-rendering a whole turn per delta depends on. `agent-*reads-*`
 * reads large files instead, and `agent-100tools-x5-*` makes its calls five
 * at a time, so one step's message carries five tool parts.
 * `agent-20tools-wait3000ms-300cps` waits three seconds before each step's
 * first token, as a hosted model does: every step's assistant message then
 * sits empty for that long, which the instant fixtures never show.
 * `unicode-300cps` streams prose with em dashes, curly quotes and Cyrillic
 * paragraphs and a 150-line TypeScript fence whose comments and strings carry
 * the same characters. A string with any character above Latin-1 is stored by
 * V8 as two bytes per character, which changes what concatenation, slicing,
 * regex lexing and hashing cost; the ASCII documents never reach that path.
 * `stream-20000cps`, `code-20000cps`, `unicode-20000cps` and the
 * `agent-*tools-20000cps` models exist only to seed long sessions quickly.
 *
 * A prompt from `fixture-conversations.mjs` overrides all of the above: the
 * request gets that conversation's scripted tool steps and answer at seeding
 * speed, whatever the model, so design shots show a history that reads like
 * real work. No perf scenario sends those prompts.
 */

import { createServer } from "node:http"
import { resolve } from "node:path"
import process from "node:process"
import { fileURLToPath } from "node:url"

import { fixtureMessageText, planScriptedResponse } from "./fixture-conversations.mjs"
import { serveFixtureForge, serveFixtureGit } from "./fixture-forge.mjs"
import { FIXTURE_CLASSIFIER_PATH, fixtureClassifierResponse } from "./fixture-routing.mjs"

const FIXTURE_PROVIDER_ID = "perf"
const FIXTURE_RATES = [100, 300, 600, 1200]
const FIXTURE_CODE_RATES = [300, 1200]
const FIXTURE_UNICODE_RATES = [300, 1200]
// Not a streaming stimulus: answers in about a second, so a session with a
// hundred turns of realistic history can be built in minutes (see
// seed-long-session.mjs).
const FIXTURE_SEED_RATE = 20000
const FIXTURE_THINK_SECONDS = [30]
const FIXTURE_AGENT_STEPS = [20, 40]
const FIXTURE_AGENT_PARALLEL = [{ calls: 100, parallel: 5 }]
// The seeding rate grows agentic history quickly (`profile:session --grow`).
const FIXTURE_AGENT_RATES = [300, FIXTURE_SEED_RATE]
const THINK_ANSWER = "Done."
const CHUNK_CHARACTERS = 4

const LIVE_MODEL = "parity-live"
const LIVE_TABLE = "| Policy | Delay |\n| --- | --- |\n| Fixed | 1 second |\n| Exponential | Doubles |\n"
const LIVE_CALLS = new Map([
  ["tool", { name: "glob", arguments: { pattern: "*.md" } }],
  ["web-search", { name: "websearch", arguments: { query: "compare fixture retry policies" } }],
  ["permission", { name: "read", arguments: { path: "parity-permission.secret" } }],
  ["question", {
    name: "question",
    arguments: {
      questions: [{
        header: "Retry policy",
        question: "Which retry policy should withRetry use?",
        options: [
          { label: "Exponential backoff", description: "Double the wait after each failure." },
          { label: "Fixed delay", description: "Wait the same time before every retry." },
        ],
      }, {
        header: "Retry limit",
        question: "How many attempts should withRetry make?",
        options: [
          { label: "Three attempts", description: "Stop after three attempts." },
          { label: "Five attempts", description: "Stop after five attempts." },
        ],
      }],
    },
  }],
])

const planLiveResponse = (scenario, toolResults) => {
  const call = LIVE_CALLS.get(scenario)
  return {
    delayMs: scenario === "busy" ? 30_000 : 0,
    charactersPerSecond: 75,
    reasoning: scenario === "reasoning" ? "I will compare both options before choosing a retry policy." : undefined,
    text: toolResults > 0 ? "The fixture tool has finished.\n"
      : call ? "Running the fixture tool.\n"
      : scenario === "table" ? LIVE_TABLE
      : "This is a streamed reply from the browser parity fixture.\n",
    toolCalls: call && toolResults === 0 ? [{ id: `call_parity_${scenario}`, ...call }] : [],
  }
}

// Read-only lookups over the session's directory: small results, no
// permission prompt, and a different one on each step.
const AGENT_GLOBS = ["packages/*/package.json", "scripts/perf/*.mjs", "*.md", ".agents/skills/*/SKILL.md"]
const AGENT_STEP_TEXT = (step, total) => `Step ${step} of ${total}: listing files that the answer should mention.\n\n`

// What an `agent-*reads-*` model reads instead of globbing: source files of
// about 1,500 lines each, so every step carries the full file output a real
// agent's reads do. `isolated-server.mjs` writes them into the project.
export const AGENT_READ_FILES = ["perf-read/alpha.ts", "perf-read/beta.ts", "perf-read/gamma.ts", "perf-read/delta.ts"]
const AGENT_READ_FILE_LINES = 1500

export const agentReadFileContent = (name) => Array.from({ length: AGENT_READ_FILE_LINES / 6 }, (_, index) => [
  `/** Resolves owner ${index} of ${name} and caches the answer for the next lookup. */`,
  `export function resolveOwner${index}(entries: Map<string, { ownerId: string; revision: number }>, key: string) {`,
  `  const entry = entries.get(key + ":${index}")`,
  "  if (!entry) return undefined",
  `  return { ownerId: entry.ownerId, revision: entry.revision + ${index}, source: "${name}" }`,
  "}",
].join("\n")).join("\n")

const SECTION = (index) => `## ${index}. Executing a call in a bytecode virtual machine

A bytecode virtual machine executes a function call by creating a new **activation record**, binding the
arguments, and transferring control to the callee's first instruction. The caller's state is preserved so that
execution resumes at the instruction after the call once the callee returns. Round ${index} of this document
repeats the explanation so that the response is long enough to measure.

1. The compiler emits a \`CALL\` instruction carrying the argument count.
2. The interpreter pops the callee and its arguments from the operand stack.
3. A frame is pushed holding the return address, the base pointer and the locals.
4. The dispatch loop continues at the callee's entry point.

\`\`\`python
def call(vm, argc):
    callee = vm.stack[-argc - 1]
    frame = Frame(callee, base=len(vm.stack) - argc, return_ip=vm.ip)
    vm.frames.append(frame)
    vm.ip = callee.entry
\`\`\`

\`\`\`rust
fn call(&mut self, argc: usize) -> Result<(), VmError> {
    let base = self.stack.len() - argc;
    let callee = self.stack[base - 1].as_function()?;
    self.frames.push(Frame { base, return_ip: self.ip, function: callee.clone() });
    self.ip = callee.entry;
    Ok(())
}
\`\`\`

\`\`\`typescript
function call(vm: Vm, argc: number): void {
  const base = vm.stack.length - argc
  const callee = asFunction(vm.stack[base - 1])
  vm.frames.push({ base, returnIp: vm.ip, fn: callee })
  vm.ip = callee.entry
}
\`\`\`

| Aspect | Stack machine | Register machine |
|---|---|---|
| Operands | implicit, on the operand stack | explicit register indices |
| Instruction size | small | larger |
| Instruction count | higher | lower |
| Call setup | arguments already in place | arguments copied into a window |

Returning reverses the sequence: the result is moved to where the caller expects it, the frame is popped, and
the instruction pointer is restored from the saved return address.

`

const FIXTURE_DOCUMENT = [1, 2, 3].map(SECTION).join("")

const FENCE = "```"

// Plain string concatenation in the sample: nested template literals would
// need escaping here and add nothing to what is measured.
const CODE_FUNCTION = (index) => [
  `/** Resolves the owner of entry ${index} and caches the answer. */`,
  `export function resolveOwner${index}(entries: Map<string, Entry>, key: string): Owner | undefined {`,
  `  const cacheKey = key + ":${index}"`,
  "  const cached = ownerCache.get(cacheKey)",
  "  if (cached) return cached",
  "  const entry = entries.get(key)",
  `  if (!entry || entry.revision < ${index}) return undefined`,
  `  const owner = { id: entry.ownerId, label: "owner-" + entry.ownerId, depth: ${index % 7} }`,
  "  ownerCache.set(cacheKey, owner)",
  "  return owner",
  "}",
  "",
].join("\n")

const FIXTURE_CODE_DOCUMENT = [
  "## Ownership index",
  "",
  "The index below resolves an owner once per key and revision, then serves every later read from the cache.",
  "",
  `${FENCE}typescript`,
  "type Entry = { ownerId: string; revision: number }",
  "type Owner = { id: string; label: string; depth: number }",
  "",
  "const ownerCache = new Map<string, Owner>()",
  "",
  Array.from({ length: 22 }, (_, index) => CODE_FUNCTION(index + 1)).join("\n") + FENCE,
  "",
  "Each function is independent, so the cache can be cleared per revision without touching the others.",
  "",
].join("\n")

// Prose a Ukrainian-speaking user actually receives: typographic punctuation
// mixed into English, and whole Cyrillic paragraphs.
const UNICODE_PROSE = (index) => `## ${index}. Чому рядок «важить» удвічі більше — and why it matters

The renderer receives every delta as a JavaScript string. A string that holds only Latin-1 characters is stored
one byte per character; the moment a single “curly quote”, an em dash — like this one — or a Cyrillic letter
arrives, the whole string becomes two bytes per character. Section ${index} says it again so the response is long.

Коли модель відповідає українською, кожен фрагмент тексту містить кирилицю, тож усі операції над рядком —
конкатенація, пошук, розбиття на блоки Markdown — працюють із дворазовим представленням. Це не помилка,
а властивість рушія V8, і її варто вимірювати на реальному тексті, а не на ASCII.

- “Smart quotes” and ‘single ones’ … ellipses, and non-breaking spaces between numbers and units: 42 ms.
- Списки з тире — звичайна річ: «лапки-ялинки», апостроф у слові «пам’ять», і знак № ${index}.
- Mixed: the cache key «owner:${index}» is hashed — not compared — on every read.

`

const UNICODE_CODE_FUNCTION = (index) => [
  `/** Повертає власника запису ${index} — і кешує відповідь. */`,
  `export function ownerLabel${index}(entries: Map<string, Entry>, key: string): string {`,
  `  const cacheKey = key + "→${index}"`,
  "  const cached = labelCache.get(cacheKey)",
  "  if (cached !== undefined) return cached",
  "  const entry = entries.get(key)",
  `  // Немає запису — повертаємо «невідомо», а не порожній рядок.`,
  `  if (!entry) return "невідомо — ${index}"`,
  `  const label = "Власник “" + entry.ownerId + "” (рівень ${index % 5})"`,
  "  labelCache.set(cacheKey, label)",
  "  return label",
  "}",
  "",
].join("\n")

const FIXTURE_UNICODE_DOCUMENT = [
  UNICODE_PROSE(1),
  UNICODE_PROSE(2),
  "Нижче — індекс власників, який тримає підписи в кеші:",
  "",
  `${FENCE}typescript`,
  "type Entry = { ownerId: string; revision: number }",
  "",
  "// Кеш підписів: ключ — «запис→номер», значення — готовий рядок.",
  "const labelCache = new Map<string, string>()",
  "",
  Array.from({ length: 12 }, (_, index) => UNICODE_CODE_FUNCTION(index + 1)).join("\n") + FENCE,
  "",
  UNICODE_PROSE(3),
].join("\n")

// Every Markdown construct the chat renders, for side-by-side visual checks
// of two renderers rather than for timing.
const FIXTURE_SHOWCASE_DOCUMENT = [
  "# Showcase heading",
  "",
  "A paragraph with **bold**, *italic*, ~~struck~~, `inline code`, a [named link](https://example.com/page) and a bare https://example.com/docs URL.",
  "",
  "## Lists and tasks",
  "",
  "- First item",
  "- Second item with a nested list",
  "  - Nested one",
  "  - Nested two",
  "",
  "1. Ordered one",
  "2. Ordered two",
  "",
  "- [x] Done task",
  "- [ ] Open task",
  "",
  "> A quote with **bold** text.",
  ">",
  "> A second quoted paragraph.",
  "",
  "## Table",
  "",
  "| Name | Value | Note |",
  "| :--- | ---: | :---: |",
  "| alpha | 1 | `code` |",
  "| beta | 22 | a longer note that wraps when the column is narrow enough to need it |",
  "",
  "## Math",
  "",
  "Inline $E = mc^2$ and \\(a^2 + b^2 = c^2\\); currency stays text: $5 and $10.",
  "",
  "$$\\int_0^1 x^2\\,dx = \\frac{1}{3}$$",
  "",
  "\\[",
  "\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}",
  "\\]",
  "",
  "## Disclosure",
  "",
  "<details><summary>Click to expand</summary>",
  "",
  "Hidden **content** with a list:",
  "",
  "- one",
  "- two",
  "",
  "</details>",
  "",
  "## Diagram",
  "",
  `${FENCE}mermaid`,
  "graph TD",
  "  A[Start] --> B{Check}",
  "  B -->|yes| C[Done]",
  "  B -->|no| A",
  FENCE,
  "",
  "## Code",
  "",
  `${FENCE}python`,
  "def greet(name: str) -> str:",
  '    return f"Hello, {name}!"',
  FENCE,
  "",
  FENCE,
  "plain fence without a language",
  FENCE,
  "",
  "Raw HTML stays text: <div class=\"fixed\">inert</div>",
  "",
  "---",
  "",
  "Final line after a rule.",
  "",
].join("\n")

const parseModel = (model) => {
  const think = /think-(\d+)s/.exec(String(model ?? ""))
  if (think) return { delayMs: Number(think[1]) * 1000, charactersPerSecond: 1200, document: THINK_ANSWER, toolSteps: 0 }
  const agent = /agent-(\d+)(tools|reads)(?:-x(\d+))?(?:-wait(\d+)ms)?-(\d+)cps/.exec(String(model ?? ""))
  if (agent) {
    return {
      delayMs: Number(agent[4] ?? 0),
      charactersPerSecond: Math.max(1, Number(agent[5])),
      document: FIXTURE_DOCUMENT,
      toolSteps: Number(agent[1]),
      reads: agent[2] === "reads",
      parallel: Math.max(1, Number(agent[3] ?? 1)),
    }
  }
  const rate = /(stream|code|unicode|showcase)-(\d+)cps/.exec(String(model ?? ""))
  const documents = { code: FIXTURE_CODE_DOCUMENT, unicode: FIXTURE_UNICODE_DOCUMENT, showcase: FIXTURE_SHOWCASE_DOCUMENT }
  return {
    delayMs: 0,
    charactersPerSecond: rate ? Math.max(1, Number(rate[2])) : 300,
    document: documents[rate?.[1]] ?? FIXTURE_DOCUMENT,
    toolSteps: 0,
  }
}

/**
 * What this request should answer. An agent model counts the tool results
 * since the last user message: while calls remain it says a line and makes
 * the next `parallel` of them in one step, and once every call has run it
 * streams the document. Counting from the last prompt makes every turn of a
 * long session agentic, not only the first.
 */
const planResponse = (model, body) => {
  const messages = Array.isArray(body.messages) ? body.messages : []
  const lastPrompt = messages.findLastIndex((message) => message?.role === "user")
  const liveScenario = model === LIVE_MODEL
    ? /^fixture:([\w-]+)\b/i.exec(fixtureMessageText(messages[lastPrompt]?.content).trim())?.[1]?.toLowerCase()
    : undefined
  const scripted = planScriptedResponse(messages, liveScenario)
  if (scripted) return { delayMs: 0, charactersPerSecond: FIXTURE_SEED_RATE, ...scripted }
  const { delayMs, charactersPerSecond, document, toolSteps, reads, parallel = 1 } = parseModel(model)
  const toolResults = messages.slice(lastPrompt + 1).filter((message) => message?.role === "tool").length
  if (model === LIVE_MODEL) return planLiveResponse(liveScenario, toolResults)
  if (toolSteps > 0 && toolResults < toolSteps) {
    const calls = Array.from({ length: Math.min(parallel, toolSteps - toolResults) }, (_, offset) => {
      const call = toolResults + offset
      return reads
        ? { id: `call_fixture_${call + 1}`, name: "read", arguments: { path: AGENT_READ_FILES[call % AGENT_READ_FILES.length] } }
        : { id: `call_fixture_${call + 1}`, name: "glob", arguments: { pattern: AGENT_GLOBS[call % AGENT_GLOBS.length] } }
    })
    return { delayMs, charactersPerSecond, text: AGENT_STEP_TEXT(toolResults + 1, toolSteps), toolCalls: calls }
  }
  return { delayMs, charactersPerSecond, text: document, toolCalls: [] }
}

const chunkFrame = (model, delta, finishReason = null) => ({
  id: "chatcmpl-fixture",
  object: "chat.completion.chunk",
  created: 0,
  model,
  choices: [{ index: 0, delta, finish_reason: finishReason }],
})

const sseFrame = (payload) => `data: ${JSON.stringify(payload)}\n\n`

const readBody = (request) => new Promise((resolveBody) => {
  let body = ""
  request.on("data", (chunk) => { body += chunk })
  request.on("end", () => {
    try {
      resolveBody(JSON.parse(body || "{}"))
    } catch {
      resolveBody({})
    }
  })
})

const usageFor = (text) => ({ prompt_tokens: 1, completion_tokens: Math.ceil(text.length / 4), total_tokens: 1 + Math.ceil(text.length / 4) })

/**
 * Streams text against a wall-clock schedule rather than a fixed interval, so
 * timer drift cannot change the delivered rate between runs. Resolves once the
 * whole text is out, or rejects when the client went away first.
 */
const streamText = (response, model, text, { delayMs, charactersPerSecond }, field = "content") => new Promise((resolveStream, reject) => {
  const startedAt = Date.now() + delayMs
  let sent = 0
  const timer = setInterval(() => {
    const elapsedSeconds = Math.max(0, Date.now() - startedAt) / 1000
    const due = Math.min(text.length, Math.floor(elapsedSeconds * charactersPerSecond))
    while (sent < due) {
      const next = Math.min(due, sent + CHUNK_CHARACTERS)
      response.write(sseFrame(chunkFrame(model, { [field]: text.slice(sent, next) })))
      sent = next
    }
    if (sent < text.length) return
    clearInterval(timer)
    resolveStream()
  }, 5)
  response.on("close", () => {
    clearInterval(timer)
    reject(new Error("client closed the stream"))
  })
})

const streamCompletion = async (response, model, body) => {
  const plan = planResponse(model, body)
  response.write(sseFrame(chunkFrame(model, { role: "assistant", content: "" })))
  // A Stop scenario owns completion; machine speed must not end its worker first.
  if (model === "wait-for-stop") return
  try {
    // A scripted step may think first: `reasoning_content` deltas, which the
    // OpenAI-compatible provider turns into a reasoning part.
    if (plan.reasoning) await streamText(response, model, plan.reasoning, plan, "reasoning_content")
    await streamText(response, model, plan.text, plan)
    if (plan.reasoningAfter) await streamText(response, model, plan.reasoningAfter, plan, "reasoning_content")
  } catch {
    return
  }
  if (plan.toolCalls.length > 0) {
    // The shape the OpenAI protocol streams calls in: each call's name with
    // its first frame under its own index, the arguments as they are
    // produced, and a matching finish reason.
    plan.toolCalls.forEach(({ id, name, arguments: args }, index) => {
      response.write(sseFrame(chunkFrame(model, { tool_calls: [{ index, id, type: "function", function: { name, arguments: "" } }] })))
      response.write(sseFrame(chunkFrame(model, { tool_calls: [{ index, function: { arguments: JSON.stringify(args) } }] })))
    })
    response.write(sseFrame({ ...chunkFrame(model, {}, "tool_calls"), usage: usageFor(plan.text) }))
  } else {
    response.write(sseFrame({ ...chunkFrame(model, {}, "stop"), usage: usageFor(plan.text) }))
  }
  response.end("data: [DONE]\n\n")
}

const startFixtureProvider = (port, { verifyControl = false, forgeGitDirectory } = {}) => new Promise((resolveServer, reject) => {
  const activeRequests = verifyControl ? new Map() : null
  let parityAuthFailure = false
  const server = createServer(async (request, response) => {
    if (forgeGitDirectory && (serveFixtureGit(request, response, forgeGitDirectory) || serveFixtureForge(request, response, forgeGitDirectory))) return
    if (request.method === "POST" && request.url === FIXTURE_CLASSIFIER_PATH) {
      const { questions } = await readBody(request) ?? {}
      response.writeHead(200, { "content-type": "application/json" })
      response.end(JSON.stringify(fixtureClassifierResponse(questions)))
      return
    }
    if (request.method === "PUT" && ["/__parity/auth-error/on", "/__parity/auth-error/off"].includes(request.url)) {
      parityAuthFailure = request.url.endsWith("/on")
      response.writeHead(204).end()
      return
    }
    if (activeRequests && request.method === "GET") {
      const url = new URL(request.url, "http://localhost")
      if (url.pathname === "/__verify/active") {
        const session = url.searchParams.get("session")
        const prompt = url.searchParams.get("prompt")
        const active = Boolean(session && prompt) && [...activeRequests.values()].some((entry) => entry.session === session && entry.prompt.includes(prompt))
        response.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
        response.end(JSON.stringify({ active }))
        return
      }
    }
    if (request.method !== "POST" || !request.url?.endsWith("/chat/completions")) {
      response.writeHead(404).end()
      return
    }
    const body = await readBody(request)
    const messages = Array.isArray(body.messages) ? body.messages : []
    const prompt = fixtureMessageText(messages.findLast((message) => message?.role === "user")?.content)
    if (parityAuthFailure && body.stream && body.model === "thinking" && prompt === "Exercise the fixture authentication error.") {
      response.writeHead(401, { "content-type": "application/json" })
      response.end(JSON.stringify({ error: { message: "Fixture credentials were rejected.", type: "invalid_request_error", code: "invalid_api_key" } }))
      return
    }
    // Title generation and other auxiliary calls are not part of the stimulus.
    if (!body.stream) {
      response.writeHead(200, { "content-type": "application/json" })
      response.end(JSON.stringify({
        id: "chatcmpl-fixture",
        object: "chat.completion",
        created: 0,
        model: body.model,
        choices: [{ index: 0, message: { role: "assistant", content: "Streaming capture" }, finish_reason: "stop" }],
        usage: usageFor("Streaming capture"),
      }))
      return
    }
    if (activeRequests) {
      const id = Symbol()
      activeRequests.set(id, {
        session: String(request.headers["x-opencode-session-id"] ?? ""),
        prompt,
      })
      response.once("close", () => activeRequests.delete(id))
    }
    response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" })
    void streamCompletion(response, body.model, body)
  })
  server.on("error", reject)
  server.listen(port, "127.0.0.1", () => resolveServer(server))
})

/** OpenCode configuration that registers this provider; pass it as `OPENCODE_CONFIG_CONTENT`. */
export const fixtureProviderConfig = (port) => ({
  provider: {
    [FIXTURE_PROVIDER_ID]: {
      npm: "@ai-sdk/openai-compatible",
      name: "Performance fixture",
      options: { baseURL: `http://127.0.0.1:${port}/v1`, apiKey: "unused" },
      models: Object.fromEntries([
        ...FIXTURE_RATES.map((rate) => [`stream-${rate}cps`, { name: `Fixture stream, ${rate} characters/s` }]),
        ...FIXTURE_CODE_RATES.map((rate) => [`code-${rate}cps`, { name: `Fixture code block, ${rate} characters/s` }]),
        ...FIXTURE_UNICODE_RATES.map((rate) => [`unicode-${rate}cps`, { name: `Fixture non-Latin prose and code, ${rate} characters/s` }]),
        ...["stream", "code", "unicode", "showcase"].map((kind) => [`${kind}-${FIXTURE_SEED_RATE}cps`, { name: `Fixture ${kind}, seeding speed` }]),
        ...FIXTURE_THINK_SECONDS.map((seconds) => [`think-${seconds}s`, { name: `Fixture silence, ${seconds}s` }]),
        ["wait-for-stop", { name: "Fixture waits until stopped" }],
        [LIVE_MODEL, { name: "Parity Live Fixture", reasoning: true, tool_call: true }],
        ...FIXTURE_AGENT_STEPS.flatMap((steps) => FIXTURE_AGENT_RATES.flatMap((rate) => [
          [`agent-${steps}tools-${rate}cps`, { name: `Fixture agent, ${steps} tool calls then ${rate} characters/s`, tool_call: true }],
          [`agent-${steps}reads-${rate}cps`, { name: `Fixture agent, ${steps} file reads then ${rate} characters/s`, tool_call: true }],
        ])),
        // Parallel calls: a step that makes several calls at once is one
        // message with that many tool parts.
        ...FIXTURE_AGENT_PARALLEL.flatMap(({ calls, parallel }) => FIXTURE_AGENT_RATES.map((rate) => [
          `agent-${calls}tools-x${parallel}-${rate}cps`,
          { name: `Fixture agent, ${calls} tool calls ${parallel} at a time, then ${rate} characters/s`, tool_call: true },
        ])),
        ["agent-20tools-wait3000ms-300cps", { name: "Fixture agent, 20 tool calls, 3 s to each step's first token, then 300 characters/s", tool_call: true }],
        // OpenCode gives `patch` instead of `edit` and `write` to models named
        // `gpt-*`; this one exists so a scripted turn can call `patch`.
        ["gpt-5-scripted", { name: "Fixture GPT-style model, patch tool", tool_call: true }],
      ]),
    },
  },
})

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const port = Number(process.argv[2] ?? 4601)
  if (process.argv.includes("--print-config")) {
    console.log(JSON.stringify(fixtureProviderConfig(port)))
  } else {
    const forgeArg = process.argv.slice(3).find((arg) => arg.startsWith("--forge-git-directory="))
    await startFixtureProvider(port, { verifyControl: process.argv.includes("--verify-control"), forgeGitDirectory: forgeArg?.slice("--forge-git-directory=".length) })
    console.log(`Fixture provider listening on http://127.0.0.1:${port}/v1 (${FIXTURE_DOCUMENT.length} characters per response)`)
    console.log(`Models: ${Object.keys(fixtureProviderConfig(port).provider[FIXTURE_PROVIDER_ID].models).map((id) => `${FIXTURE_PROVIDER_ID}/${id}`).join(", ")}`)
  }
}
