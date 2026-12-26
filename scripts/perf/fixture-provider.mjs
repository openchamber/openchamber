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
 * `motion-wait900ms-300cps` is the turn `profile:chat-motion` measures: its
 * steps bring the chat one kind of change at a time (a call, a group forming,
 * growing, rolling and closing, a burst, the answer), each `wait` apart so
 * that one animation is over before the next begins. The provider keeps the
 * time of every step under `GET /__perf/steps`.
 * `rhythm-recorded` sends its reply in the pieces and gaps a hosted model's reply
 * reached the app with, `rhythm-opening` the same after 2,000 characters at once, `rhythm-paragraphs` in pieces from a sentence to two
 * paragraphs, and `rhythm-even` sends the same text four characters at a time.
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
const FIXTURE_LOAD_CHILDREN = [3, 6]
const FIXTURE_AGENT_PARALLEL = [{ calls: 100, parallel: 5 }]
// The seeding rate grows agentic history quickly (`profile:session --grow`).
const FIXTURE_AGENT_RATES = [300, FIXTURE_SEED_RATE]
const FIXTURE_MOTION_WAITS_MS = [900, 2500]
const FIXTURE_RHYTHMS = ["even", "recorded", "opening", "paragraphs"]
const THINK_ANSWER = "Done."
const CHUNK_CHARACTERS = 4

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

const MOTION_SHELL = (step) => ({ name: "shell", arguments: { command: `seq 1 ${40 * step}`, description: `Print ${40 * step} lines` } })
const MOTION_READ = (index) => ({ name: "read", arguments: { path: AGENT_READ_FILES[index % AGENT_READ_FILES.length] } })
const MOTION_GLOB = (index) => ({ name: "glob", arguments: { pattern: AGENT_GLOBS[index % AGENT_GLOBS.length] } })
const MOTION_GREP = (index) => ({ name: "grep", arguments: { pattern: `resolveOwner${index}\\b`, path: "perf-read" } })

const MOTION_STEPS = [
  { kind: "single-tool", text: "I will look at the owner index first, then check who reads it.", calls: [MOTION_READ(0)] },
  { kind: "group-form", text: "", calls: [MOTION_GREP(3)] },
  { kind: "group-grow", text: "", calls: [MOTION_SHELL(1)] },
  { kind: "burst", text: "", calls: [MOTION_READ(1), MOTION_GREP(7), MOTION_GLOB(1), MOTION_SHELL(2)] },
  { kind: "group-roll", text: "", calls: [MOTION_READ(2), MOTION_GREP(11)] },
  { kind: "group-close", text: "The readers agree on the key. Two more places to check before I answer.", calls: [MOTION_READ(3), MOTION_SHELL(3), MOTION_GLOB(2)] },
]

const MOTION_ANSWER = `The owner index resolves each entry once per revision and serves later reads from the cache.

It is safe to clear per revision, because every function builds its own key. Nothing else reads the raw map, so
the change stays inside one module.

- The key carries the revision, so a stale owner cannot be returned.
- The cache is filled on first read, never ahead of time.
- Clearing it costs one lookup per entry.

\`\`\`typescript
export function clearOwners(revision: number): void {
  for (const key of ownerCache.keys()) {
    if (key.endsWith(":" + revision)) ownerCache.delete(key)
  }
}
\`\`\`

I would add the call where the revision is bumped, and keep the rest as it is.
`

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

const RHYTHM_DOCUMENT = `The cache is **not** the problem. Every read goes through one function, and that function builds its key from the
entry and its revision, so an old owner can never come back after a change.

What costs the time is the walk before it: the index asks **every** entry for its owner, even when only one of them
changed. With a few hundred entries nobody notices. With thirteen thousand it takes longer than a frame.

There are three places that start this walk:

- **The list**, whenever a session changes its state, which happens several times a second while agents work.
- **The header**, once per opened session, because it shows the owner's name.
- **The search**, for every typed character, although it needs only the entries that match.

The first one matters most. It runs in the same frame as the text that is being drawn, so the text waits for it.

| Place | How often | Cost of one walk |
|---|---|---|
| List | 8 times a second | 21 ms |
| Header | once per session | 19 ms |
| Search | every character | 24 ms |

I would keep the function and give it the changed entries, so it looks at those and leaves the rest as they were:

\`\`\`typescript
export function refreshOwners(index: OwnerIndex, changed: readonly Entry[]): OwnerIndex {
  const next = new Map(index.byEntry)
  for (const entry of changed) {
    const owner = resolveOwner(entry)
    if (owner) next.set(entry.id, owner)
    else next.delete(entry.id)
  }
  return { ...index, byEntry: next }
}
\`\`\`

Nothing else has to change. The header and the search read the same index, so both become cheap **for free**.

1. Pass the changed entries from the event batch.
2. Keep the full walk for the first load.
3. Compare both results in a test over a random list of changes.

After that a change costs what the change is worth, and the list can follow the text without taking its frame.

One thing to watch: an entry can move to another owner **without** its own revision changing. That happens when a
folder is renamed. The event for it names the folder and not the entries, so the batch has to add every entry under it.

- A renamed folder adds its entries to the batch.
- A removed folder removes them from the index.
- A new folder changes nothing until something is put into it.

I checked how often folders are renamed in the recorded data: twice in a day. Walking a few hundred entries for that
is fine, and it keeps the common case small. The test from step 3 covers it, because its random changes include renames.
`

// Gaps in milliseconds and sizes in characters of a reply as the app received
// it, longer than the document so that it never runs out.
const RECORDED_RHYTHM = [
  [100, 4], [100, 171], [111, 14], [101, 124], [101, 27], [327, 14], [101, 110], [100, 29], [100, 13], [189, 10], [101, 91], [108, 34],
  [100, 18], [101, 44], [78, 26], [101, 36], [101, 30], [101, 25], [135, 11], [101, 78], [100, 41], [102, 20], [101, 22], [157, 7],
  [100, 66], [101, 42], [106, 42], [101, 20], [200, 18], [101, 115], [101, 32], [101, 27], [100, 8], [120, 14], [101, 70], [101, 50],
  [101, 33], [101, 35], [122, 17], [100, 58], [100, 40], [101, 25], [101, 14], [102, 8], [101, 30], [101, 20], [101, 21], [101, 22],
  [101, 19], [101, 50], [101, 51], [101, 30], [100, 15], [102, 23], [100, 43], [102, 44], [107, 38], [101, 25], [101, 37], [101, 51],
  [102, 31], [100, 38], [101, 23], [101, 28], [101, 44], [101, 44], [100, 36], [101, 33], [107, 60], [113, 19], [96, 68], [101, 37],
  [101, 39], [100, 22], [107, 19], [109, 56], [97, 28], [105, 22], [96, 37], [101, 33], [101, 61], [100, 41], [101, 28], [115, 30],
  [96, 19], [100, 45], [102, 37], [100, 40], [101, 18], [102, 30], [101, 43], [101, 39], [101, 36], [101, 57], [100, 31], [101, 21],
  [101, 54], [103, 31], [99, 41], [101, 25], [100, 27], [101, 49], [101, 29], [36, 5],
]

// From a sentence to two paragraphs at once. The short gaps land a piece while
// the previous one is still moving into place.
const PARAGRAPH_GAPS_MS = [700, 250, 900, 150, 500, 1200, 100, 350]
const PARAGRAPH_BLOCKS = [0.5, 1, 2, 1, 1, 2, 1]

const paragraphPieces = (text) => {
  const blocks = text.split(/(?<=\n\n)/)
  const pieces = []
  for (let index = 0; blocks.length > 0; index += 1) {
    const size = PARAGRAPH_BLOCKS[index % PARAGRAPH_BLOCKS.length]
    if (size >= 1) pieces.push(blocks.splice(0, size).join(""))
    else {
      const [first] = blocks.splice(0, 1)
      const cut = first.indexOf(". ") + 2
      pieces.push(...(cut > 1 ? [first.slice(0, cut), first.slice(cut)] : [first]))
    }
  }
  return pieces.map((piece, index) => ({ gapMs: PARAGRAPH_GAPS_MS[index % PARAGRAPH_GAPS_MS.length], text: piece }))
}

// One in four recorded replies opened with a few characters and then most of
// what it had to say in one piece.
const RECORDED_OPENING = [[0, 7], [96, 2026], ...RECORDED_RHYTHM]

const recordedPieces = (rhythm) => (text) => {
  const pieces = []
  let sent = 0
  for (let index = 0; sent < text.length; index += 1) {
    const [gapMs, characters] = rhythm[index % rhythm.length]
    pieces.push({ gapMs, text: text.slice(sent, sent + characters) })
    sent += characters
  }
  return pieces
}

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

// The tools a working agent cycles through: reads, searches, a shell command
// that prints while it runs, and a write that changes the working tree.
const LOAD_AGENT_READ = (step) => ({ name: "read", arguments: { path: AGENT_READ_FILES[step % AGENT_READ_FILES.length], offset: 1 + (step * 37) % 900, limit: 60 } })
const LOAD_AGENT_GLOB = (step) => ({ name: "glob", arguments: { pattern: AGENT_GLOBS[step % AGENT_GLOBS.length] } })
const LOAD_AGENT_TOOLS = [
  LOAD_AGENT_READ,
  (step) => ({ name: "shell", arguments: { command: `for i in 1 2 3 4; do echo "check ${step}.$i of the module graph"; sleep 0.4; done` } }),
  LOAD_AGENT_GLOB,
  LOAD_AGENT_READ,
  (step) => ({ name: "write", arguments: { path: `perf-load/${step % 5}.ts`, content: agentReadFileContent(`load-${step}`).slice(0, 1600) } }),
  LOAD_AGENT_READ,
  LOAD_AGENT_GLOB,
]
const LOAD_AGENT_THOUGHT = (step) => `Step ${step}. The last result narrows this down: the owner of the entry is resolved twice, once for the row and once for the group above it. I will look at the caller next and compare both paths before changing anything.\n\n${"The group reads the same record through another key, so a change to one never reaches the other. ".repeat(1 + step % 4)}`
const LOAD_AGENT_TEXT = (step) => `The caller in step ${step} passes the group key, so the cache misses on every row.\n\n${"- the row asks by id, the group asks by its own key, and neither sees the other's answer\n".repeat(2 + step % 5)}\nChecking the next file.\n\n`

// How many steps a turn takes before it answers. Varied by the prompt's length
// so that forty agents do not finish together.
const loadTurnSteps = (prompt, children) => {
  if (prompt.includes("<background-result")) return 12
  return children > 0 ? 400 : 60 + (prompt.length * 17) % 60
}

/**
 * `load-agent-*` models hold a background agent working for minutes: every
 * step thinks, says a few lines and calls one tool. `load-lead-<n>` first
 * starts that many subagents on `load-agent-300cps`, then works the same way.
 */
const planLoadAgent = (model, messages, lastPrompt, toolResults) => {
  const match = /load-(?:agent|lead-(\d+))-(\d+)cps/.exec(String(model ?? ""))
  if (!match) return null
  const prompt = fixtureMessageText(messages[lastPrompt]?.content)
  const children = prompt.includes("<background-result") ? 0 : Number(match[1] ?? 0)
  const base = { delayMs: 400 + (toolResults * 389) % 1700, charactersPerSecond: Number(match[2]) }
  if (children > 0 && toolResults === 0) {
    return {
      ...base,
      text: `Handing ${children} parts to subagents.\n\n`,
      toolCalls: Array.from({ length: children }, (_, index) => ({
        id: `call_fixture_child_${index + 1}`,
        name: "subagent",
        arguments: { agent: "general", description: `Audit part ${index + 1} of the graph`, prompt: `Audit part ${index + 1}${" of the graph".repeat(index)}.`, model: `perf/load-agent-${match[2]}cps` },
      })),
    }
  }
  const step = toolResults + 1
  if (step > loadTurnSteps(prompt, children)) return { ...base, text: SECTION(1), toolCalls: [] }
  return {
    ...base,
    reasoning: LOAD_AGENT_THOUGHT(step),
    text: LOAD_AGENT_TEXT(step),
    toolCalls: [{ id: `call_fixture_${step}`, ...LOAD_AGENT_TOOLS[step % LOAD_AGENT_TOOLS.length](step) }],
  }
}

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
  const motion = /motion-wait(\d+)ms-(\d+)cps/.exec(String(model ?? ""))
  if (motion) return { delayMs: Number(motion[1]), charactersPerSecond: Math.max(1, Number(motion[2])), document: MOTION_ANSWER, toolSteps: 0, motion: true }
  const rhythm = /rhythm-(even|recorded|opening|paragraphs)/.exec(String(model ?? ""))
  if (rhythm) {
    const pieces = { recorded: recordedPieces(RECORDED_RHYTHM), opening: recordedPieces(RECORDED_OPENING), paragraphs: paragraphPieces }[rhythm[1]]?.(RHYTHM_DOCUMENT)
    return { delayMs: 600, charactersPerSecond: 300, document: RHYTHM_DOCUMENT, toolSteps: 0, pieces, kind: "answer" }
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
  const scripted = planScriptedResponse(messages)
  if (scripted) return { delayMs: 0, charactersPerSecond: FIXTURE_SEED_RATE, ...scripted }
  const { delayMs, charactersPerSecond, document, toolSteps, reads, parallel = 1, motion, pieces, kind } = parseModel(model)
  const lastPrompt = messages.findLastIndex((message) => message?.role === "user")
  const toolResults = messages.slice(lastPrompt + 1).filter((message) => message?.role === "tool").length
  if (motion) {
    let callsBefore = 0
    for (const [index, step] of MOTION_STEPS.entries()) {
      if (toolResults <= callsBefore) {
        const calls = step.calls.map((call, offset) => ({ id: `call_motion_${lastPrompt}_${index}_${offset}`, ...call }))
        return { delayMs, charactersPerSecond, text: step.text, toolCalls: calls, kind: step.kind }
      }
      callsBefore += step.calls.length
    }
    return { delayMs, charactersPerSecond, text: document, toolCalls: [], kind: "answer" }
  }
  const loadAgent = planLoadAgent(model, messages, lastPrompt, toolResults)
  if (loadAgent) return loadAgent
  if (toolSteps > 0 && toolResults < toolSteps) {
    const calls = Array.from({ length: Math.min(parallel, toolSteps - toolResults) }, (_, offset) => {
      const call = toolResults + offset
      return reads
        ? { id: `call_fixture_${call + 1}`, name: "read", arguments: { path: AGENT_READ_FILES[call % AGENT_READ_FILES.length] } }
        : { id: `call_fixture_${call + 1}`, name: "glob", arguments: { pattern: AGENT_GLOBS[call % AGENT_GLOBS.length] } }
    })
    return { delayMs, charactersPerSecond, text: AGENT_STEP_TEXT(toolResults + 1, toolSteps), toolCalls: calls }
  }
  return { delayMs, charactersPerSecond, text: document, toolCalls: [], pieces, kind }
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

/** Sends each piece whole, at the time its gap asks for. */
const streamPieces = (response, model, { pieces, delayMs }, onPiece) => new Promise((resolveStream, reject) => {
  let due = Date.now() + delayMs
  let timer = null
  const next = (index) => {
    if (index === pieces.length) { resolveStream(); return }
    due += index === 0 ? 0 : pieces[index].gapMs
    timer = setTimeout(() => {
      response.write(sseFrame(chunkFrame(model, { content: pieces[index].text })))
      onPiece(pieces[index].text.length)
      next(index + 1)
    }, Math.max(0, due - Date.now()))
  }
  response.on("close", () => { clearTimeout(timer); reject(new Error("client closed the stream")) })
  next(0)
})

const MAX_STEP_LOG = 5000

const streamCompletion = async (response, model, body, note = () => {}) => {
  const plan = planResponse(model, body)
  response.write(sseFrame(chunkFrame(model, { role: "assistant", content: "" })))
  // A Stop scenario owns completion; machine speed must not end its worker first.
  if (model === "wait-for-stop") return
  try {
    // A scripted step may think first: `reasoning_content` deltas, which the
    // OpenAI-compatible provider turns into a reasoning part.
    if (plan.kind && plan.text) note(plan.kind, "text", Date.now() + plan.delayMs)
    if (plan.reasoning) await streamText(response, model, plan.reasoning, plan, "reasoning_content")
    if (plan.pieces) await streamPieces(response, model, plan, (size) => note("piece", "piece", Date.now(), size))
    else await streamText(response, model, plan.text, plan)
    if (plan.reasoningAfter) await streamText(response, model, plan.reasoningAfter, plan, "reasoning_content")
  } catch {
    return
  }
  if (plan.kind) note(plan.kind, plan.toolCalls.length > 0 ? "calls" : "end", Date.now())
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

const startFixtureProvider = (port, { verifyControl = false } = {}) => new Promise((resolveServer, reject) => {
  const activeRequests = verifyControl ? new Map() : null
  const steps = []
  const server = createServer(async (request, response) => {
    if (request.method === "GET" && request.url === "/__perf/steps") {
      response.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
      response.end(JSON.stringify(steps))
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
      const messages = Array.isArray(body.messages) ? body.messages : []
      activeRequests.set(id, {
        session: String(request.headers["x-opencode-session-id"] ?? ""),
        prompt: fixtureMessageText(messages.findLast((message) => message?.role === "user")?.content),
      })
      response.once("close", () => activeRequests.delete(id))
    }
    response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" })
    const session = String(request.headers["x-opencode-session-id"] ?? "")
    void streamCompletion(response, body.model, body, (kind, phase, at, size) => {
      steps.push({ session, kind, phase, at, size })
      if (steps.length > MAX_STEP_LOG) steps.shift()
    })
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
        ...FIXTURE_MOTION_WAITS_MS.map((ms) => [`motion-wait${ms}ms-300cps`, { name: "Fixture chat motion, one kind of change per step", tool_call: true }]),
        ...FIXTURE_RHYTHMS.map((rhythm) => [`rhythm-${rhythm}`, { name: `Fixture reply, ${rhythm} pieces` }]),
        ["wait-for-stop", { name: "Fixture waits until stopped" }],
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
        ["load-agent-300cps", { name: "Fixture agent that works until stopped, 300 characters/s", tool_call: true }],
        ...FIXTURE_LOAD_CHILDREN.map((children) => [`load-lead-${children}-300cps`, { name: `Fixture lead with ${children} subagents, works until stopped`, tool_call: true }]),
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
    await startFixtureProvider(port, { verifyControl: process.argv.includes("--verify-control") })
    console.log(`Fixture provider listening on http://127.0.0.1:${port}/v1 (${FIXTURE_DOCUMENT.length} characters per response)`)
    console.log(`Models: ${Object.keys(fixtureProviderConfig(port).provider[FIXTURE_PROVIDER_ID].models).map((id) => `${FIXTURE_PROVIDER_ID}/${id}`).join(", ")}`)
  }
}
