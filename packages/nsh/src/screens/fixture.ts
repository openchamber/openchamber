import type { IconName } from "../ui/icon";

export type Inline = { kind: "text" | "code" | "file"; text: string };

const text = (value: string): Inline => ({ kind: "text", text: value });
const code = (value: string): Inline => ({ kind: "code", text: value });
const file = (value: string): Inline => ({ kind: "file", text: value });

export type Block =
  | { kind: "paragraph"; content: Inline[] }
  | { kind: "heading"; text: string }
  | { kind: "list"; items: Inline[][] };

export const sidebarPages: { label: string; icon: IconName }[] = [
  { label: "Issues and PRs", icon: "git-pull-request" },
  { label: "Scheduled tasks", icon: "calendar-schedule" },
  { label: "Archive", icon: "archive" },
  { label: "Stats", icon: "bar-chart" },
  { label: "Integrations catalog", icon: "apps-2-add" },
];

export const project = { name: "relay-desk", branch: "main" };

export const session = {
  title: "Retry fix",
  prompt: "Так, виправ у retry.ts.",
  model: "Fixture stream, seeding speed",
  variant: "default",
  agent: "build",
  duration: "0.2s",
  turn: { worked: "Worked ·", changed: "Changed 1 file", added: "+12", removed: "−2", rest: "· Ran 1 command · Explored codebase" },
};

export const answer: Block[] = [
  {
    kind: "paragraph",
    content: [text("Готово. "), code("withRetry"), text(" тепер зупиняється, щойно запит скасовано, і пауза між повторами переривається разом з ним.")],
  },
  { kind: "heading", text: "Змінені файли" },
  {
    kind: "list",
    items: [
      [file("src/api/retry.ts"), text(" (+12 −2): кидаємо "), code("AbortError"), text(" далі, "), code("sleep"), text(" слухає сигнал, "), code("backoff"), text(" з розкидом.")],
      [file("src/api/client.ts"), text(" без змін: він уже передає "), code("init.signal"), text(" у "), code("withRetry"), text(".")],
    ],
  },
  { kind: "heading", text: "Що лишилось" },
  {
    kind: "list",
    items: [
      [text("Тест на скасування я не додав: "), file("retry.test.ts"), text(" працює на справжніх таймерах, і перевести його на "), code("vi.useFakeTimers()"), text(" краще окремою правкою.")],
      [code("git diff --stat"), text(" показує тільки "), file("retry.ts"), text(", тож у PR піде одна зміна.")],
    ],
  },
];

export const composer = {
  placeholder: "Plan, build, or ask. @ to mention, $ for skills, / for commands",
  model: "Fixture stream, seeding speed",
  thinking: "Default",
  agent: "Build",
};

export const workStatus = {
  context: "0.1%",
  promptCache: "0.0%",
  changed: "1 file changed",
  added: "+12",
  removed: "−2",
  skills: "4 skills",
  turn: "0.2s",
};

export const railGroups: { label: string; icon: IconName }[][] = [
  [{ label: "Context", icon: "pie-chart" }],
  [
    { label: "Git", icon: "git-branch" },
    { label: "Walkthrough", icon: "route" },
  ],
  [
    { label: "Files", icon: "file-edit" },
    { label: "Terminal", icon: "terminal-box" },
    { label: "Browser", icon: "global" },
  ],
  [
    { label: "Project knowledge", icon: "book-marked" },
    { label: "Workflows", icon: "flow-chart" },
  ],
];

export const settingsNav: { group: string; items: { label: string; icon: IconName; badge?: string }[] }[] = [
  {
    group: "OpenChamber",
    items: [
      { label: "General", icon: "settings-3" },
      { label: "Appearance", icon: "palette" },
      { label: "Chat", icon: "chat-ai-3" },
      { label: "Notifications", icon: "notification-3" },
      { label: "Sessions", icon: "chat-history" },
      { label: "Routing", icon: "signpost" },
      { label: "Shortcuts", icon: "command" },
      { label: "Voice", icon: "mic" },
      { label: "Integrations", icon: "plug" },
      { label: "Extensions", icon: "puzzle" },
      { label: "Usage", icon: "bar-chart-2" },
      { label: "About", icon: "information" },
    ],
  },
  {
    group: "Workspace",
    items: [
      { label: "Projects", icon: "folders" },
      { label: "Machines", icon: "server" },
      { label: "External tunnel", icon: "home-office", badge: "beta" },
      { label: "Git", icon: "git-branch" },
    ],
  },
  {
    group: "OpenCode",
    items: [
      { label: "Providers", icon: "cloud" },
      { label: "Web search", icon: "global" },
      { label: "Agents", icon: "ai-agent" },
      { label: "Behavior", icon: "brain" },
    ],
  },
];

export type ToolSetting = {
  title: string;
  description: string;
  icon: IconName;
  label: string;
  on: boolean;
  option?: { label: string; value: string; select: string };
};

export const toolGroups: { title: string; tools: ToolSetting[] }[] = [
  {
    title: "Running work",
    tools: [
      { title: "Sessions and worktrees", description: "Create and steer sessions and worktrees, but never delete them.", icon: "node-tree", label: "Enable the agent control tool", on: true },
      { title: "Workflows", description: "Fan large tasks out to many agents in the background. Each run waits for your approval unless you let runs start on their own.", icon: "flow-chart", label: "Workflow tool", on: false },
      { title: "Shorten sleeping leads", description: "OpenChamber shortens a long lead conversation once the lead has been idle past the provider cache. Turning this off stops only that; OpenCode still compacts a conversation that fills the context window.", icon: "lead", label: "Shorten sleeping leads", on: true },
      { title: "Schedules", description: "Create and run scheduled tasks.", icon: "calendar-schedule", label: "Enable the agent schedule tool", on: true },
      {
        title: "Browser",
        description: "Open, read and click through pages in the browser panel.",
        icon: "global",
        label: "Enable the OpenChamber Web tool",
        on: true,
        option: { label: "Browser provider", value: "OpenChamber Web", select: "Choose who answers the agent's browser actions" },
      },
      { title: "Terminal panel", description: "Let the agent list this folder's terminals and read what they printed. A terminal holds whatever was typed into it, secrets included, so this stays off until you turn it on.", icon: "terminal-box", label: "Terminal panel", on: false },
      { title: "Project actions", description: "Let the agent run this project's actions, such as its dev server, read what they print and stop the runs it started. Its runs show in the actions menu marked as started by the agent.", icon: "play", label: "Project actions", on: false },
    ],
  },
  {
    title: "In the chat",
    tools: [
      { title: "Charts and mockups", description: "Let agents show charts, tables, diagrams and interface mockups in the chat, sandboxed from your files, and ask you to pick an option there.", icon: "bar-chart-box", label: "Agent render tool", on: true },
      { title: "Images", description: "Let agents generate and edit images with a model you choose, billed by its provider.", icon: "image", label: "Enable the agent image tool", on: false },
      { title: "Secrets", description: "Let agents ask you for an API key, token or password on a private card in the chat. The value stays out of the conversation.", icon: "shield-keyhole", label: "Agent secret tool", on: true },
    ],
  },
];
