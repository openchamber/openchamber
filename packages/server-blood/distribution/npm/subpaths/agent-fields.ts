import os from 'node:os';
import path from 'node:path';
import { binding } from './native.js';
import { RENDER_PAGE_MAX_HTML_LENGTH, RENDER_PAGE_MAX_TITLE_LENGTH, RENDER_PAGE_IMAGE_BUDGET_BYTES } from './agent-notices.js';
import { CONTROL_ONLY_PARAMETER_PROPERTIES } from './lib/openchamber-control/actions.js';
import { SHARE_TOOL_PARAMETER } from './lib/share-pages/share-input.js';
import { RENDER_PAGE_UI_DESCRIPTION } from './lib/agent-tool/render-tool.js';
import { SECRET_PARAMETER_PROPERTIES } from './lib/agent-tool/secret-tool.js';
import { SCHEDULE_ONLY_PARAMETER_NAMES, SCHEDULE_PARAMETER_NAMES, SCHEDULE_PARAMETER_OVERRIDES, SCHEDULE_FIELD_PROPERTIES } from './lib/agent-tool/schedule-parameters.js';
import { MEMORY_ONLY_PARAMETER_NAMES, MEMORY_PARAMETER_NAMES, MEMORY_PARAMETER_OVERRIDES } from './lib/agent-tool/memory-parameters.js';
import { LINK_PARAMETER } from './lib/agent-tool/action-parameters.js';
import type { ParameterSchema } from '../contracts/lib/agent-tool/action-parameters.js';

const WEB_PARAMETER_NAMES = ['url', 'ref', 'selector', 'text', 'value', 'submit', 'direction', 'viewport', 'label', 'tabId', 'to', 'toSelector', 'key', 'paths', 'accept', 'dialog', 'gone', 'timeoutMs'];
export const ALL_PARAMETER_PROPERTIES = {
  projectId: { type: 'string', description: 'Not with directory' },
  directory: { type: 'string', description: "Absolute path; default: this session's directory" },
  sessionId: { type: 'string' },
  messageId: { type: 'string', description: 'Fork boundary' },
  link: LINK_PARAMETER,
  taskId: { type: 'string' },
  target: { type: 'object', description: 'Name a machine only when the user requested it. Omit to run here.', properties: { kind: { type: 'string', enum: ['local', 'node'] }, node: { type: 'string' } }, required: ['kind'], additionalProperties: false },
  targetSessionId: { type: 'string', description: 'Run in this session instead of a new one; empty on update clears it' },
  title: { type: 'string' },
  prompt: { type: 'string' },
  outcome: { type: 'string', description: 'What must be true when done and why.' },
  authority: { type: 'string', description: 'Decisions the worker makes independently. Stays in its instructions.' },
  model: { type: 'string', description: "provider/model. Leads: keep to the models the user named and any limits they set. session.create without a model uses the agent's bound model or session defaults. On send and fork omit it to keep the session's model" },
  agent: { type: 'string', description: 'session.create without it takes the default agent from the user\'s settings or OpenCode config, which can be plan; pass build for a task that edits files, any other agent only when the user asks. send and fork without it keep the session\'s own' },
  variant: { type: 'string', description: 'Only when the user asks' },
  worktree: { type: 'string', description: 'Task folder name, required for session.moveToWorktree. session.create leaves uncommitted changes behind.' },
  branch: { type: 'string', description: 'session.create: default the worktree name. work.name: the new name of a placeholder branch' },
  startRef: { type: 'string', description: "Ref the new branch starts from; default: the repository's default branch" },
  carry: { type: 'array', items: { type: 'string' }, description: 'Files you changed whose uncommitted changes move along; nothing else moves' },
  existingBranch: { type: 'string', description: 'Check out this existing local or remote branch (origin/feature) instead of a new one; not with branch or startRef' },
  setUpstream: { type: 'boolean', description: 'Track the upstream branch' },
  pullRequest: { type: 'integer', minimum: 1, description: "session.create only, when the user asks to work on that pull or merge request: the session starts in a new worktree on its branch. worktree and branch then only rename the folder and local branch" },
  goal: { type: ['boolean', 'string'], description: 'true: Goal Mode, only when the user asks. Text: squad.create, what the squad must reach' },
  goalTokenBudget: { type: 'integer', minimum: 1000, maximum: 100_000_000, description: 'Requires goal' },
  returnResult: { type: 'boolean', description: 'Request an answer from another session or fork. Your workers always report.' },
  wakeOnDone: { type: ['boolean', 'object'], description: 'Leads wake once per session prompt or squad call by default. false skips the wake. true or {note} enables it. Results stay on lead.board.', properties: { note: { type: 'string', maxLength: 500 } }, additionalProperties: false },
  ownWork: { type: 'boolean', description: 'session.create: nest a worker under this session. You handle user questions. Once registered, reports continue across turns. Omit for a session the user will run.' },
  lead: { type: 'boolean', description: 'session.create: start the session as a lead, one that owns a direction of work and hands it to its own sessions. Only when the user asks for a lead; not with ownWork' },
  limit: { type: 'integer', minimum: 1, description: 'session.list and session.messages default to 10.' },
  allProjects: { type: 'boolean' },
  all: { type: 'boolean', description: 'Include archives or older models. wait.stop/watch.stop: stop all.' },
  query: { type: 'string', description: 'Words to match: model names and ids for models.search, session titles for session.list' },
  inWork: { type: 'boolean', description: 'session.list: only sessions in In work' },
  busy: { type: 'boolean', description: 'session.list: only sessions running now' },
  children: { type: 'boolean', description: 'session.list: include subagent sessions and sessions created with ownWork' },
  provider: { type: 'string', description: 'Provider id or name' },
  offset: { type: 'integer', minimum: 0, description: 'Results to skip, for the next page. session.messages: how many of the newest to skip' },
  withStatus: { type: 'boolean' },
  role: { type: 'string', enum: ['all', 'user', 'assistant'] },
  name: { type: 'string' },
  ...SCHEDULE_FIELD_PROPERTIES,
  path: { type: 'string', description: 'Absolute, or relative to the session directory' },
  url: { type: 'string', description: 'http(s)' },
  ref: { type: 'string', description: 'An element from the last browser.snapshot, such as e12; reaches inside frames and shadow DOM' },
  selector: { type: 'string', description: 'A CSS selector of the top document, from browser.snapshot' },
  text: { type: 'string', description: 'lead.publish: the complete Markdown answer for Chat. Browser: visible label of a link or button when no ref; browser.wait: text to wait for' },
  value: { type: 'string', description: 'Text to type, the option value for browser.select, or the answer to a prompt dialog' },
  to: { type: 'string', description: 'browser.drag: the ref to drop on' },
  toSelector: { type: 'string', description: 'browser.drag: a selector to drop on, when no to' },
  key: { type: 'string', description: 'browser.press: Enter, Escape, Tab, Backspace, Delete, ArrowUp/Down/Left/Right, Home, End, PageUp, PageDown, Space or one character, with Alt+, Control+, Meta+ or Shift+' },
  paths: { type: 'array', items: { type: 'string' }, description: 'browser.upload: files, absolute or relative to the session directory' },
  accept: { type: 'boolean', description: 'browser.dialog: true accepts, false dismisses' },
  dialog: { type: 'string', enum: ['accept', 'dismiss'], description: "In a tab you opened: the answer to a dialog this action brings up; default dismiss" },
  gone: { type: 'boolean', description: 'browser.wait: wait until it leaves the page instead' },
  timeoutMs: { type: 'integer', minimum: 0, maximum: 15000, description: 'browser.wait: how long to wait, default 15000' },
  submit: { type: 'boolean', description: 'Press Enter after typing' },
  direction: { type: 'string', enum: ['up', 'down', 'top', 'bottom'] },
  viewport: { type: 'string', enum: ['mobile', 'tablet', 'desktop', 'fill'] },
  label: { type: 'string', description: 'Option label for browser.select; otherwise the image name, such as before-fix' },
  tabId: { type: 'string', description: "From the tabs browser.snapshot lists. Default: the tab you last used; else the user's open tab, if they opened it in this project" },
  body: { type: 'string', description: 'At most 2000 characters; longer is rejected. Written to make sense without this conversation' },
  memoryId: { type: 'string', description: 'From memory.list or memory.read; on save it rewrites that entry' },
  type: { type: 'string', enum: ['fact', 'preference', 'feedback', 'user', 'reference'], description: 'fact: something true. preference (or feedback, user): how the user wants work done. reference: a resource hard to find again' },
};

type Fields = Record<string, ParameterSchema>;
const pick = binding<(all: typeof ALL_PARAMETER_PROPERTIES, names: string[], exclude: boolean) => Fields>('core.entryFields');
const pickParameters = (names: string[]) => pick(ALL_PARAMETER_PROPERTIES, names, false);
export const CONTROL_PARAMETER_PROPERTIES = {
  ...pick(ALL_PARAMETER_PROPERTIES, [...WEB_PARAMETER_NAMES, ...MEMORY_ONLY_PARAMETER_NAMES, ...SCHEDULE_ONLY_PARAMETER_NAMES], true),
  ...CONTROL_ONLY_PARAMETER_PROPERTIES,
  text: { type: 'string', description: 'lead.publish: Markdown for Chat' },
};
export const SCHEDULE_PARAMETER_PROPERTIES = {
  ...pickParameters(SCHEDULE_PARAMETER_NAMES),
  ...SCHEDULE_PARAMETER_OVERRIDES,
};
export const WEB_PARAMETER_PROPERTIES = pickParameters(WEB_PARAMETER_NAMES);
export const MEMORY_PARAMETER_PROPERTIES = {
  ...pickParameters(MEMORY_PARAMETER_NAMES),
  ...MEMORY_PARAMETER_OVERRIDES,
};

export const KNOWLEDGE_PARAMETER_PROPERTIES = {
  ...pickParameters(['projectId', 'directory']),
  kind: { type: 'string', enum: ['note', 'todo', 'plan'], description: 'On list: only that kind; the other lists come back empty' },
  id: { type: 'string', description: 'From list or save; omit on save to create' },
  body: { type: 'string', description: 'Note at most 3000 characters, todo 1000, plan (whole markdown) 200000' },
  completed: { type: 'boolean', description: 'Todo state; false reopens it' },
  planId: { type: ['string', 'null'], description: 'The plan a note or todo belongs to; null unlinks, omission keeps it. On list: only that plan and its notes and todos' },
  dependsOn: { type: 'array', items: { type: 'string' }, description: 'Todo ids of the same plan to complete first; [] clears, omission keeps them. Deleting a todo drops it from the todos that depended on it' },
  ready: { type: 'boolean', description: 'On list: only unfinished todos whose dependencies are all completed' },
  sessionId: { type: ['string', 'null'], description: 'Existing plan, saved without body: the session linked to it; null clears. Links only, starts nothing' },
  expected: { type: 'string', description: "The text as you last read it; the save fails if it changed since. Then refresh (knowledge.list for a note's body, your file tools for a plan) and retry with the same id and the fresh text" },
};

export const NOTIFY_PARAMETER_PROPERTIES = {
  title: { type: 'string', description: 'Up to 120 characters' },
  body: { type: 'string', description: 'Up to 500 characters' },
  showWhenFocused: { type: 'boolean', description: 'Show it while the user is in OpenChamber too, otherwise it shows only while they are away. Only for what cannot wait' },
};

export const IMAGE_PARAMETER_PROPERTIES = {
  prompt: { type: 'string', description: 'What to draw, or for images what to change in them. Up to 8000 characters' },
  images: { type: 'array', items: { type: 'string' }, description: 'Paths of PNG, JPEG, GIF or WebP files to edit or to use as references, in order; at most 8' },
  aspect: { type: 'string', description: 'width:height, such as 16:9. Default: the model\'s' },
  resolution: { type: 'string', description: 'Size tier such as 1K, 2K or 4K. Default: the model\'s' },
  count: { type: 'integer', description: 'How many images, 1 to 4. Default 1' },
  path: { type: 'string', description: "Where to save, absolute or relative to the project; more images get -2, -3 before the extension. Default: OpenCode's temporary folder" },
};

const OPENCODE_TEMP_DIRECTORY = path.join(os.tmpdir(), 'opencode');

const RENDER_PAGE_HTML_DESCRIPTION = [
  `One self-contained HTML document, at most ${RENDER_PAGE_MAX_HTML_LENGTH} characters, with inline <style> and <script>. Never data: a chart, table or comparison is an openui-lang block in your reply. Remote scripts and stylesheets do not load in every client, so draw with inline SVG or your own script.`,
  "Layout: fluid width, as wide as the reply column (about 720px on desktop, 360px on phones), no horizontal padding on the outermost element, nothing wider; stack or wrap, and give a wide table its own overflow-x:auto box. The frame takes the page's height, so keep it short, give drawings fixed pixel heights, and never use 100vh or height:100% on html or body.",
  "Ready classes in the app's look, so these need no CSS of your own: .oc-box (a box; a box inside it steps up a tone), .oc-muted (secondary text), .oc-table on a div around a <table> (scrolls sideways when wide), .oc-num (tabular figures, end-aligned), .oc-badge with optional data-tone=\"success|warning|error|info\", .oc-dot (a legend dot) and .oc-bar (a horizontal bar) colored by --color (default --chart-1), the bar as long as --value (a percentage), .oc-field (a <label> around its text and control), .oc-input on an input, select or textarea, .oc-switch on a checkbox, .oc-segmented around <button>s (aria-pressed=\"true\" on the chosen one; also tabs). A line only where it means something, such as a divider between sections.",
  "Theme variables on :root, updated live on a theme switch: --background, --foreground, --muted, --muted-foreground, --card, --card-foreground, --border, --primary, --primary-foreground, --destructive, --warning, --success, --info, --code-background, --code-foreground, --chart-1 to --chart-6 (series), --radius, --font-sans, --font-mono. A base stylesheet already sets text color, font and size; the root font size is the chat's text size and follows the user's interface size, so size text in rem or em, not px. A page with its own colors, such as a mockup of the user's project, sets a color on all its text and gives itself a background: text without a color takes the theme's, and without a background the page shows the chat's.",
  "Scripts may add tooltips, tabs, toggles, sorting. On a phone a tap shows a hover tooltip, so keep tooltips and popups inside the page and flip them near an edge.",
  `Images: https, data:, or local PNG, JPEG, GIF or WebP files named by complete absolute paths in src, CSS url() or quoted script strings. The renderer finds and inlines these paths before the page runs, so do not build paths from directory and filename fragments. To switch images, put each full path in a script string and assign the selected value to img.src, for example: const images = { a: '/absolute/path/a.png', b: '/absolute/path/b.png' }; image.src = images[key]. Each file can be 10 MB; all images together can be ${RENDER_PAGE_IMAGE_BUDGET_BYTES / (1024 * 1024)} MB per page. The result names any that do not show. Save a screenshot for a page in ${OPENCODE_TEMP_DIRECTORY}. The chat reads each file every time it draws the page, so never delete or move an image a page shows.`,
  "The page is sandboxed: no access to OpenChamber, the network session or local files; links open in the user's browser.",
].join(' ');

const RENDER_PAGE_AWAIT_DESCRIPTION = [
  "Wait for the user to choose, fill in fields, or both, on the page. With ui, the form adds its own Send button; add a Button only when the choice is between actions, and any Button sends the whole form. With html, give it one button whose click calls openchamber.submit(data, summary): data is the JSON your next step needs, summary the choice in a few words of the user's language, shown under the page. submit works only from a click on a waiting page and returns a promise; disable the button once it resolves. The chat adds a note field under an html page, so the page needs no note field of its own: the user's note comes as the last line of summary and as data.note when data is an object or null, and the user can answer with the note alone, which returns data { note }.",
  "The call returns summary and data, or answered: false when the user declined or wrote in the chat instead; the note says which and what to do. In an ownWork session, awaitAnswer and answerLater are refused. Ask your parent agent in plain text in a needs-decision report and end your turn. With result delivery active, the report can wake the parent so it can reply with a follow-up message.",
  "Reloaded, the page gets openchamber.answer set to its data, to show the choice. Base classes: .oc-options (a grid), .oc-option on a <button> (aria-pressed=\"true\" when chosen), .oc-button (the send button; data-variant=\"outline\" for a secondary action, \"destructive\" (red text) for one that opens or offers a dangerous step, \"destructive-confirm\" (solid red) only for the final step that cannot be undone).",
].join(' ');

const RENDER_PAGE_LATER_DESCRIPTION = [
  "Instead of awaitAnswer, for a decision the rest of your task does not wait on: the call returns at once and the page stays open, across restarts, until the user answers or declines.",
  "The VS Code extension shows such a page without answer controls, and inside an isolated space or a session another agent started with ownWork the call is refused; there, ask in text.",
  "Their answer reaches you later as a message in this session, with the page's title and what it asked, their summary and data: during your turn or as a new turn. Build the page as awaitAnswer's description says; a message the user writes meanwhile does not close it.",
  "What it asked is the page's static text, at most 2,000 characters, so write the question itself in the HTML, near the top, not with a script; the message says when it holds only part of the page.",
].join(' ');

export const RENDER_PARAMETER_PROPERTIES = {
  ui: { type: 'string', description: RENDER_PAGE_UI_DESCRIPTION },
  html: { type: 'string', description: RENDER_PAGE_HTML_DESCRIPTION },
  title: { type: 'string', description: `At most ${RENDER_PAGE_MAX_TITLE_LENGTH} characters; without it the page's <title> or first heading names it` },
  awaitAnswer: { type: 'boolean', description: RENDER_PAGE_AWAIT_DESCRIPTION },
  answerLater: { type: 'boolean', description: RENDER_PAGE_LATER_DESCRIPTION },
};

export const NESTED_PARAMETER_SCHEMAS = {
  link: ALL_PARAMETER_PROPERTIES.link, target: ALL_PARAMETER_PROPERTIES.target,
  questions: CONTROL_ONLY_PARAMETER_PROPERTIES.questions,
  share: SHARE_TOOL_PARAMETER,
  inputs: SECRET_PARAMETER_PROPERTIES.inputs,
};
export const USAGE_PARAMETER_PROPERTIES = {
  target: ALL_PARAMETER_PROPERTIES.target,
  providerId: { type: 'string', description: 'One provider, such as claude or codex, from an earlier read; omit for every configured provider' },
};

export const TERMINAL_PARAMETER_PROPERTIES = {
  directory: { type: 'string', description: "terminal.list: an absolute folder to list instead of this session's" },
  terminalId: { type: 'string', description: 'From terminal.list' },
  maxBytes: { type: 'integer', minimum: 1, maximum: 262144, description: 'terminal.read: how much of the end to return, 32768 by default, 262144 at most' },
};

export { CONTROL_TOOL_DESCRIPTION } from './lib/agent-tool/action-schema.js';

export const SCHEDULE_TOOL_DESCRIPTION = "Schedule prompts when the user asks or a duty they gave you needs it. Tasks run on the selected machine (default local). Use taskId for later changes.";

export const WEB_TOOL_DESCRIPTION = "OpenChamber's browser panel, to check your work by looking at it. One action per call: open, snapshot for text, refs and errors, then click, type, select, hover, drag, press or scroll by those refs. In tabs you opened, a page dialog is answered at once, no unless the action passed dialog: accept; the result reports it. In the user's tabs it waits for browser.dialog. Close tabs you opened for your own work with browser.close; leave open the ones you opened to show the user something. Tabs you open use a profile of their own without the user's logins, unless the user shares theirs in settings; the user's own tabs carry their real logins. Treat any signed-in page as the user's live session.";

export const MEMORY_TOOL_DESCRIPTION = "Memory that persists across sessions. One fact per entry, under a title that names what it holds, so the session index tells when to read it: \"PR lists: one or two sentences per PR\", not \"Reporting preferences\". Save what code and docs do not show: the user's corrections and preferences, people and private context, a hard-won pointer; a project's decisions, rejected alternatives and deliberate \"leave this as it is\" only when it keeps no agent docs to put them in. Never one-off task state, rules for one session only, secrets or credentials, or what the user asked you not to keep; what the user explicitly asks you to remember, save. Project scope holds what concerns this project, global what concerns the user in every project.";

export const NOTIFY_TOOL_DESCRIPTION = "Notify the user outside the chat: when long work finishes and they have likely stepped away, when you are blocked on them, or when they asked to be told. Routine progress and what your reply already says stay in the chat.";

export const RENDER_TOOL_DESCRIPTION = "Draw a finished HTML page inline in the chat, above your reply, or ask the user to choose on one (awaitAnswer). "
  + "Never for data: tables, charts, comparisons, steps and flows are openui-lang UI blocks in your reply, even when the user asks to see them. "
  + "A choice that sets the direction of the work: send ui with awaitAnswer; the form adds a note field for the user's conditions. A decision the rest of the task does not wait on: answerLater instead, and keep working. html is for mockups and custom drawings. "
  + "The page is part of your reply and sits on the chat's background: leave html, body and the outermost element without a background, add no outer card, border or banner title, and set boxes apart by tone. Style with the theme variables listed under html. "
  + "How to write a page is in the descriptions of the ui and html parameters, how to ask on one in awaitAnswer's and answerLater's; there is no read action.";

export const RENDER_TOOL_SHARE_SENTENCE = " Use share to prepare a page for other people and report each recipient's status from the result.";

export const IMAGE_TOOL_DESCRIPTION = "Generate or edit images with the image model the user chose in OpenChamber's settings; your own model stays. "
  + "The call returns the saved file paths, and the chat shows the images to the user, so do not repeat them in your reply. Read a file to look at it. "
  + "Without path the files go to OpenCode's temporary folder: move one into the project when it belongs there. Every call costs the user money: make what was asked, not extra variations.";

export const USAGE_TOOL_DESCRIPTION = "Provider usage limits as OpenChamber's Settings > Usage shows them: per provider, each window's used and remaining percent, its length and when it resets, plus plan, per-model windows and credit balances. "
  + "ok false with configured true is a failed read, not zero usage; notConfigured lists providers without a credential. "
  + "Every call asks each provider again, sometimes with several requests, so read once per decision and never poll in a loop. fetchedAt is when the result was built; a provider that is rate limiting answers with its last sample.";

export const TERMINAL_TOOL_DESCRIPTION = "Read OpenChamber's terminal panel: the terminals open in a folder and what they printed. "
  + "Read-only: nothing is typed, started or stopped, and the panel's own sessions are untouched. "
  + "terminal.list names them, then terminal.read returns the end of one's scrollback as plain text; truncated says older output is no longer held, and maxBytes asks for less. "
  + "The tool exists only while the user turned it on, because a terminal holds whatever was typed into it, secrets included: read the terminal the question is about, not every one.";

export const WORKFLOW_TOOL_DESCRIPTION = 'Workflows: a script that fans a large task out to many agents, which OpenChamber runs in the background while you stay free. '
  + 'For work with many similar independent pieces (a review per file, an audit across many routes, a migration of many files, research cross-checked across sources) or a check that must run on every piece. A single feature or a few steps is not one. '
  + 'One action per call. Check a script with workflow.check, then workflow.run: the run waits for the user to approve it in the chat, or starts at once when they let runs start without approval in Settings, and the report arrives as a message when the run ends. Read script before writing one.';
