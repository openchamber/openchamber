# Session Knowledge

What a session must be told about the project: that session's pinned notes and
plans, the index of what the agent has remembered, the rules for the managed
tools, and the branch it works on.

## Why it is here and not in the UI

The client used to own this: it assembled the text, decided when to send it, and
remembered what it had sent in a module-scoped map. A session started without a
UI got nothing at all: scheduled tasks and sessions the agent dispatches build
their prompts on the server and never touch the browser. So every sender calls
`sync` here, the UI through `POST /api/session-knowledge/sync`.

## The contract

`session.metadata.openchamber.project_context_pins` owns the note and plan ids
attached to that session. Pins never come from project-wide note or plan state.
A new-session draft passes its pins into this metadata when its first message
creates the session. `setPin` writes a merge patch of that one list, so the
session's other metadata is left alone, and the next send writes the changed pin
set into the instruction entries.

An explicit pin from a hub project sends a copy of that one note or plan to the
machine session. The copy belongs to session metadata, not the machine project:
it remains available when the hub is offline. Unpinning removes it; pinning again
captures the latest saved text.

Directories beneath the managed `~/.config/openchamber/chats` root resolve to that root before project context and project memory are read. Every ordinary chat therefore shares one Chats knowledge owner instead of creating an unreachable context store for each dated session directory.

## Why the JSON parser sits on each route

No global JSON body parser is installed: the generic OpenCode proxy needs the
request stream unread, so each route that takes a body attaches `express.json`
itself.

## How it reaches the agent

The text lives in OpenCode as the session's instruction entries
(`PUT`/`DELETE /api/experimental/session/:id/instructions/entries/:key`), one per
source:

| Key | Holds |
|---|---|
| `openchamber.pinned` | pinned notes and plan bodies |
| `openchamber.memory` | memory titles and the omission count |
| `openchamber.memory-rules` | when to read and save memory |
| `openchamber.guidance` | control actions: linking, waiting, dispatch and wake replies |
| `openchamber.naming` | naming in a worktree or space |
| `openchamber.machines` | available remote dispatch options |
| `openchamber.actions` | starting the app from saved project actions |
| `openchamber.render` | UI blocks, pages and runnable commands |
| `openchamber.secrets` | private secret requests |
| `openchamber.workflow` | when to offer a workflow and agree on models |
| `openchamber.cards` | how to call the available card tools |
| `openchamber.checkout` | the directory and branch the session works on |
| `openchamber.response-style` | the user's current response style |
| `openchamber.extensions` | what active extensions add: their UI block components and their instructions (`../guests/agent-context.js`) |
| `openchamber.lead` | for a lead only: how a lead works (`../session-lead/`) |
| `openchamber.lead-brief` | for a lead only: its file paths, current direction and any size warning, refreshed on file changes |
| `openchamber.lead-decisions` | current decision index at compaction, separate so a brief edit only resends the brief |
| `openchamber.team-rules` | the lead's current `<sessionId>.team.md` for its owned children and squad workers |
| `openchamber.authority` | decisions delegated to the child or to the worker on its current task |

The brief directory watcher updates team rules with instruction writes only.
There is no message or wake. A worker sees a change on its next step. Keep
the file around 1,000 characters because every edit adds the whole changed
entry to each worker's history. An empty or deleted file clears that entry.
An unreadable file preserves the last value. The authority entry is separate
so a rules edit cannot replace a worker's assignment.
An edit cannot restore instructions removed by the agent's permissions.

Local children read the file at sync. Remote children and squad workers get
the text with the initial dispatch. The hub sends edits through the paired
agent channel and refreshes the remote entries on reconnect. Each recipient
checks the authenticated hub and owner session or squad against its own
metadata. While offline it keeps the last instructions it received. A local
sync on that machine leaves the hub's entry alone.

`sync` compares against OpenCode's current entry list and writes only changes.
Brief refreshes share the session's sync queue and reread the file inside
it so an older sync cannot overwrite an edit. A refresh requires the active
lead instruction, which a full sync removes when the control tool is disabled.
If the list fails, it sends every intended put and removal. Keys owned by other
plugins are left alone. Group rules that change together: an instruction update
adds the entire changed value to the model's history, even for a one-line edit.
The first sync after upgrading replaces or clears the old combined guidance.

This happens right before a message goes out: the UI awaits it
before the prompt request, the queue, scheduled tasks and dispatched sessions
call it in process. An empty text removes the entry. A key left out of
`buildKnowledgeEntries` keeps what the session holds. User-facing UI sends pass
the current style, including main chat, btw forks, UI-queued messages and fusion
judges. A disabled setting returns empty text and removes the entry. A failed
settings read omits the style and preserves the existing entry.

Internal subagents, scheduled tasks and multi-run lanes pass an explicit empty
style to clear one inherited from an earlier user-facing send. A send into the
user's own session, including `session.send`, server-delivered queued messages,
review handoffs, review feedback and auto-review, omits the style and preserves
the entry. A review session starts with no entry of its own, so its sends leave
it that way too.

The extension reader runs in process and starts nothing, because every send
waits on it. When the catalog cannot be read the extensions entry is left out,
so the session keeps the one it holds.

OpenCode does the rest. The first values go into the session's system prompt;
a value that changed or went away is announced to the agent at its next step as
a system message, and an unchanged write tells it nothing. Compaction keeps the
current values, revert does not cut them, and a fork copies them. So OpenChamber
keeps no record of what a session was told, and the knowledge is never a
message in the transcript.

It used to be one. The block went in as a synthetic message ahead of the prompt,
a signature in the session metadata recorded what was delivered, compaction
re-sent it, and a revert that cut it cleared the signature. The model read that
message as one from the user: after an automatic compaction weaker models
answered it instead of doing the work (#4877). Sessions from that time keep the
old block in their transcript and hear the entries once more on their next
message.

## What the panel reads

`collectSummary` counts the pinned notes and plans and names them, and never
reads a plan body. The panel shows counts and names, and reading every pinned
plan off disk to show a number would make opening the panel cost what sending a
message costs.

Each pinned note carries its `origin`, the chat it was taken from: `{ sessionId,
messageId? }`, or `null` for a note with none. A text copy pinned for a session
on another machine has no `origin` field, because its note lives in the other
machine's project. The phone's pinned row shows a note only when its origin is
none or its own session, so a client must be able to tell "no origin" from "the
server did not say" (an older server), which is why none is an explicit `null`.

A session with nothing pinned answers without reading the project.

## Failure behaviour

Nothing here may fail a send. A message without its background costs the agent
some context; a failed send costs the user their message. `sync` never throws:
it resolves `false` and the message goes out. One entry that fails to write does
not hold back the others.

While memory is on, every session with the tool is told when to save, even with an empty
store. The tool description alone is read only when the agent already means to
call it, so agents told nothing here saved only when the user said "remember".
The session hears "nothing is stored yet" only when both scopes loaded.

Memory holds what is personal to the user. Project knowledge (decisions,
rules, recipes, gotchas) goes to the project's own agent docs when it has them
(`AGENTS.md`, skills, module docs), and to memory only when it has none or the
fact must stay out of the repository. Told only to skip what the docs already
held, agents saved every new project rule to memory, the one-call path: a store
grew to hundreds of entries, many copying module docs, and the rules never
reached a teammate's agents. Unfinished work goes to project todos and plans.
A lead gets a narrower save rule: corrections to how it leads go in its brief
(`../session-lead/`).

The save rule also says to save before the final reply. The chat shows only the
last step's text as the answer, so an agent that answered, then saved, then
wrote one closing line had its whole answer folded into Activity.

A source that will not load never blanks the rest: an unreadable memory store
still writes the pinned notes. A memory scope that failed to load is left out
rather than indexed as empty, which would teach the agent to store again what it
already has. When the session's pins or the project's notes and plans cannot be
read, the pinned entry is left out, so the session keeps the one it holds: an
empty block would remove the user's pinned context over a read that failed. A
session with nothing pinned clears the entry without reading the project, so an
unpin still takes effect while the project cannot be read. The tool entries stay as the session
holds them too while its metadata cannot be read: only the metadata says
whether it is a lead or a Squad worker, and guessing "ordinary" would swap in
rules that contradict its own and append both versions to its history. Entries
the agent has no tool for are still removed. A pinned plan whose
markdown cannot be read stays in the block marked `(plan content unavailable)`
rather than disappearing, so one broken attachment does not shrink the context
silently. The summary fails when the session's pins or its pinned notes and
plans cannot be read, and its route answers 500. It used to answer empty lists,
and a client could not tell "nothing pinned" from "could not read": the phone's
pinned row would drop its notes on a failed read. A client keeps the last answer
it had and shows nothing new. When only the shared plans cannot be read
(`sharedPlansError` of the project context), the summary answers 200 with what
was read and names the pinned plans it could not find in `unreadablePlans`, so a
client keeps those and takes the rest. Memory counts that will not load still read as 0.

Each of the pinned and memory entries is cut at 8,000 characters, and says so.
The memory index is fitted to that budget before it is cut: whole titles, newest
first per scope, then a count of the older ones left out and a pointer to
`memory.list`. Once a title does not fit, the older titles in that scope go with
it, so a short old title never displaces a long newer one.
`measureMemoryIndex` reports that budget, the characters the index uses and how
many titles it leaves out, in the shape `../agent-memory/dreaming.js` reads.
A full project store's titles outgrow the budget on their own, and
cutting the rendered text dropped the newest entries mid-title. Titles carry no
type tag for the same reason: it cost a sixth of the index and decided nothing.
The response style keeps the full custom text allowed by settings, up to 50,000
characters. It has no knowledge-entry truncation budget.

VS Code has no OpenChamber session-knowledge route. Its shared UI writes or
removes only `openchamber.response-style` through the directory-scoped OpenCode
SDK before sending. An omitted style still preserves the entry. Web, desktop,
hosted mobile and Capacitor use the server sync above.

## Whether the agent has the tools

Every entry in `TOOL_ENTRY_KEYS` is written only while the session's agent has
OpenChamber's tools, read once per sync through `isToolHost(directory)`. An
OpenCode that OpenChamber launched has them by construction. An external one
(`OPENCODE_HOST`, skip-start or the shared service) has them in a folder where
it loaded the bridge plugin (`../opencode/external-plugin-bridge.ts`), and the
sync asks that folder: it waits for the location's plugins to activate
(`waitForLocationPlugins`), then calls the plugin's `openchamber.prove` RPC
with a fresh nonce, and the plugin answers its HMAC under the token in the
bridge file. A missing RPC with no `openchamber` plugin listed, a plugin with
no live bridge, or a proof under another token is "no", and the entries are
removed. A check that could not answer (OpenCode unreachable, activation past
the wait, a timeout, or a missing RPC while the plugin is still listed, which
is a config reload between its teardown and its new setup) leaves those
entries as the session holds them; the other entries are written as usual.

Having the plugin is the first half. The second is the agent that answers:
OpenCode does not offer an agent a tool its rules deny for every resource, so
each line of guidance is written only when that agent may use the tool it is
about (`readAgentRules`, judged by `isActionDenied` in
`../opencode/permission-rules.ts`, which follows OpenCode's own check). The
rules are the agent's, then the session's, and the last match wins. An agent
that denies `openchamber_render` hears nothing of pages, UI blocks or the Run
button; one that denies `openchamber` gets no linking, naming, dispatch, lead
or checkout text; `openchamber_memory` takes the memory entry with it. Before
this, an agent with a tool denied was still told to call it (#8440).

The agent is the one the session runs on, and OpenCode's default (the first it
lists) for a session without one. The entries follow the session's agent at the
moment it changes. The queue, scheduled tasks, dispatched sessions and reviews
switch the agent before they sync. The app syncs first and switches after, and a
form answer switches without a send, so the server syncs on the switch itself:
`POST /api/session/:id/agent` passes through this module on its way to
OpenCode and syncs for the agent in its body first. Model routing switches a
session to a category's agent after the app's sync, and syncs again then
(`afterAgentSwitch` in `../routing/`). Rules that cannot be read (OpenCode
unreachable, the location's plugins not active yet, an agent OpenCode does not
list) count as a check that could not answer: the tool entries stay as the
session holds them.

Two agents with the same tools get the same text, so a switch between them
writes nothing new and OpenCode announces nothing. A switch to an agent with
other tools changes only the affected entries. OpenCode announces each change
once, at that agent's first step.

### Why sync on the agent switch and not have the sender name its agent

The app could pass the picked agent with its pre-send sync. Every sender that
switches an agent would then have to remember to, and two already did not fit:
a form answer has no sync, and routing picks the agent on the server after the
app's. The switch request is the one place every such path goes through, and
it costs a sync only when the agent really changes.

### Why the answering agent's rules and not the tool description

Moving each rule into its tool's description would keep it away from an agent
without the tool for free, since a denied tool's description is never sent. It
was tried first and went unread: a description is read only by an agent that
already means to call the tool (*When to draw a page*, *When to link*). So the
text stays in the session's instructions and the session is told only about the
tools its agent has.

### Why ask the location and not read the plugin list or the config

The global config says what should load, not what did: a project config can
turn the plugin off, and a folder added before the plugin's directory existed
loads nothing until OpenCode restarts. The plugin list says what loaded, but
not whose plugin it is: an `openchamber` plugin from another OpenChamber's
data dir lists the same way and would hand this server's guidance to a session
whose tools call someone else. The RPC answers from the plugin instance in
that exact location of the server OpenChamber talks to, and the HMAC ties it
to this OpenChamber's token without sending the token over OpenCode's API. It
needs no state to expire: a plugin removed or disabled stops answering on the
next send.

## When to link

A session whose agent has the `openchamber` tool (the setting is on and the
agent has OpenChamber's tools) is also told when to link an issue or change to
it with `session.link` (`SESSION_LINK_GUIDANCE`), and only here: the tool's
description does not repeat it. Stated only in the action's description it went unread: an
agent handed an issue to investigate saw no reason to open a session-control
tool, so it never linked anything. It goes into `openchamber.guidance`.

The same sessions are told how to hand work to another session
(`DISPATCH_GUIDANCE`). The shared control rule names `tools.openchamber` inside `execute`, and the direct
`openchamber` tool when `execute` is unavailable. Told only "the openchamber tool", an agent looked for a direct tool
of that name, found `openchamber_secret` and `openchamber_render`, and called
those again and again (#6608). The owned `session.create` is written out as a
full call, because OpenCode has a tool of the same name in Code Mode: agents
picked it with `ownWork: true`, which it drops, and got sessions without a parent
(#9648). The guidance also sends part of the agent's own task to its subagent
tool, so a dispatch stays something the user asked for.

### Why one wake instruction and not one per reply setting

`WAKE_REPLY_GUIDANCE` asks for what changed and what still waits on the user,
and says nothing about whether earlier replies are open or folded. Wording
picked by `keepEarlierReplies` can be wrong: the chat applies the switch at
once, while a background result wakes the agent on the entry written before
the last send, and a failed settings read cannot tell what the user sees.

## Which branch the session works on

`WORK_NAME_GUIDANCE` is included only while the managed tool is available and
the session works in a linked worktree or isolated space. Main checkouts and
plain folders keep their session titles without an agent naming instruction.
Eligibility is read for the current directory on every send; a failed read
withholds the naming guidance.

While the agent has the managed `openchamber` tool, `openchamber.checkout`
names the session's directory and the branch checked out there
(`readCheckoutBranch`, read on every send). An agent once went on editing on a
branch another session had switched the shared checkout to while it was
talking with the user: nothing it could see said the branch had changed. Now
OpenCode tells it the entry changed, and the agent decides what that means.
The directory is in the value, so a session moved to another worktree reads as
a move. Detached HEAD and directories outside a Git repository write
"This session works in `<dir>`, with no branch checked out." A failed Git read
leaves the previous entry as it is. Dispatched prompts resolve the target
session's own `location.directory` through `client.session.get` before syncing;
an unavailable location skips sync and preserves its entries. Without the tool
the checkout entry is removed.

While that branch still has the placeholder name OpenChamber generated (Quick
worktree's `agile-chipmunk`) and was never pushed (`readPlaceholderBranch`,
which is `readRenameableGeneratedBranch` in `../git`), the entry adds an
instruction: name the task with `work.name` and pass `branch`, the branch
named after the task in the repository's own naming or else
`<type>/<short-kebab-case>`, with no tool prefix; `work.name` renames it.
An issue's placeholder (`issue-180-merry-salamander`) keeps its number, which
`../git` puts in front of the last segment of the agent's name
(`fix/180-login-timeout`), and the instruction says so, so the agent does not
fight it.
Said only in the `work.name` answer, the first agent to hear it read it and
went on; told to run `git branch -m` beside `work.name`, weaker models named
the task and dropped the rename, so `work.name` now refuses a placeholder
worktree without `branch` (`../openchamber-sessions/work-naming.js`). A
rename changes the entry, so OpenCode tells the agent about the new branch
and the instruction leaves with it. A failed placeholder check tells only the
branch. The agent picks the name, since it fits the repository where a slug
of the task title would not.

What the agent can do about a busy checkout, moving into a worktree, is
introduced in the tool's own description (`../agent-tool/DOCUMENTATION.md`),
never stated here as a rule. Whether a busy checkout calls for a worktree
depends on how the user works.

## When to draw a page

### Invariants

`ui-blocks-guidance.ts` is generated from `packages/ui/src/components/chat/uiBlocks/guidance.ts` by `bun run --cwd packages/ui ui-blocks:generate`. Changes to the guidance originate in that source so regeneration preserves them.

A session whose agent has the `openchamber_render` tool (the setting is
on and the agent has OpenChamber's tools, read through `isPageRenderingAvailable`)
is told how to draw UI blocks inside its reply (`UI_BLOCKS_GUIDANCE`, generated
from the UI's block catalog into `ui-blocks-guidance.ts`, see
`packages/ui/src/components/chat/uiBlocks/DOCUMENTATION.md`) and when a page
still beats them (`RENDER_PAGE_GUIDANCE`): how something looks, or a custom
drawing the block components do not cover. Data is never a page, even when the
user asks to see it: in a bench, DeepSeek V4.1 Flash answered "show it" with
an HTML chart while the guidance only preferred blocks, and the `html`
description still taught it how to draw charts.
Stated only in the tool description, it went unread: asked for a breakdown of
lines of code per package, an agent answered with a list and drew the chart
only when asked again. The guidance holds the cases and the limits (no block
for a few numbers, at most one page per answer), the mockup exception, and
asking with a page (`awaitAnswer`) when the user has to choose between visual
options, and `answerLater` when the rest of the task does not wait on the
choice; the tool description repeats none of it. Data and structure go to
blocks because they look the same whatever model writes them, while a page's
look depends on the model writing good HTML. It goes into `openchamber.render`, so a
change to the text reaches running sessions on their next message.

## Commands the user runs

A session with `openchamber_render` is told to give a command the user should
run themselves in a `bash` fence and end the turn (`REPLY_COMMAND_GUIDANCE`):
that fence gets a Run button,
and the agent continues from the output by itself
(`packages/ui/src/components/chat/markdown/DOCUMENTATION.md`). The render tool
is the sign of a session a person reads; the text has no tool of its own to
hang on. Without it an agent used a plain fence, which has no button. The text
rules out prompts because OpenCode runs the command with stdin closed.

## When to ask for a secret

A session whose agent has the `openchamber_secret` tool (the setting is on and
the agent has OpenChamber's tools, read through `isSecretRequestAvailable`) is told
to ask for any secret on the tool's card and never in the chat
(`SECRET_REQUEST_GUIDANCE`). An agent needs the rule before it thinks of the
tool, and a token pasted in the chat stays in the transcript. The tool
description says only what the card does.

## When to offer a workflow

A session whose agent has the `openchamber_workflow` tool (a build with
workflows, the setting on, and the agent has OpenChamber's tools, read through
`isWorkflowAvailable`) is told when a task is big enough for one
(`WORKFLOW_GUIDANCE`). A run costs many agents, so the agent starts one only
when the user asks; when it sees a task with many similar independent pieces
it says so and offers one. Small tasks never get one. The text asks for a model
per phase in the same message and starts the run once the user agrees to them:
without a model named every agent runs on the session's own model, often the
most expensive one, and dozens of those cost many times a cheap model. A lead gets none of `DISPATCH_GUIDANCE`, `WAKE_REPLY_GUIDANCE` and
`WORKFLOW_GUIDANCE`: its own rules cover the same ground the other way round
(`../session-lead/DOCUMENTATION.md`). It keeps the block language and the page
rules, with the part on asking replaced by `LEAD_ASKING_GUIDANCE`: a lead asks
on its question cards, and a waiting page or form would hold its turn while its
children report.

## Other machines

How to send work to another machine (`machines.list`, `target: { kind: 'node' }`,
setting up a missing project) is guidance, not tool
description: `MACHINES_GUIDANCE` for a session with the control tool,
`WORKFLOW_MACHINES_GUIDANCE` for one with the workflow tool. Both appear only
while at least one machine lets this computer's agents use it
(`isMachineWorkAvailable`, the hub's `hasMachinesForAgents`); an unreadable
answer counts as none. The tool descriptions are static plugin text and say
nothing about other machines, so an agent on a computer whose machines all have
agents off (`../nodes/DOCUMENTATION.md`) is never told they exist. A switch
flipped in Settings reaches the agent with the next sync, which runs before
every message goes out; nothing pushes it into an idle session.

## When to run a project action

A session whose agent has the `openchamber_actions` tool (the setting on and
the agent has OpenChamber's tools) and whose project has actions for this platform
is told to run the app through them (`PROJECT_ACTIONS_GUIDANCE`, read through
`hasProjectActions`): people kept a skill that told the agent how to start their
dev server, while the action already held the command. A project without
actions, a folder outside every project, a space's folder and a setup that
cannot be read get no line, so the tool costs nothing where it has nothing to
run.

## Where the tools are called

`directToolsGuidance` names the available render, secret and workflow tools.
Use a direct call when the model sees that declaration, otherwise look it up
in `execute` and await it. The bundled server supports nested chat cards;
an external host can offer the same tools directly.

Search for the exact tool name with `limit: 1`. In a DeepSeek V4.1 Flash
turn asking for a choice on a page, a namespace guess and a keyword search
returned 72,045 characters together. The exact search returned 9,744.
With all four card tools enabled on the isolated OpenCode 2.6 host, a
one-word reply used 8,585 first-request input tokens including cache reads,
versus 14,449 with direct declarations. A turn that looks up a schema
pays for that lookup separately.

## Entries that read as instructions

Memory is the one place where text from outside can settle permanently. The
agent reads a page, decides a line is worth keeping, saves it — and from then on
it rides into every session in every project. An injection anywhere else lives
for one conversation.

`agent-memory/threat-patterns` scans on write and again on every read, so an
entry written before a pattern existed, or edited on disk since, is judged now.
A match never deletes: the entry is stored, flagged, kept out of what sessions
are told, and shown in the panel with a warning. Silently dropping it would hide
the attempt from the only person able to judge it.

Patterns, not a model — this runs on every index build. That buys the blunt
cases only, which is the honest expectation.

## The memory switch

`agentMemoryToolEnabled` decides whether memory exists for this server: off,
there is no tool, the routes answer "disabled", sessions get no index, and the
panel has no tab. It defaults to off, so nobody gets a store written about them
without turning it on.

Sessions get the index only while their agent has the tool
(`isMemoryToolAvailable`): the switch is on and the agent has OpenChamber's
tools. An external OpenCode without the bridge plugin in the session's folder
has no memory tool, so its sessions are told nothing about memory. The panel and the routes still
follow the switch alone, since the store is there either way.

Pinned notes and plans are unaffected by the memory switch and remain scoped to
the session that pinned them.

## TypeScript boundaries

The runtime's input and result contracts live in `contracts.ts`. Metadata fields
remain untrusted until their containing objects and pin strings are checked.
Missing metadata callbacks still reject reads and prevent pin writes; optional
tool-availability callbacks retain their existing fallback values.

`routes.ts` uses the existing Express factory through the declaration in
`../shared/express.d.ts` and the application contract from
`../shared/http-contracts.js`. Body and query validation remain with the route.
String guards reject non-string and blank request values before trimming.
Caught pin-write failures expose their message without assuming an Error
instance or a string message.
