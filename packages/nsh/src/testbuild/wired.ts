export type WiredState = "wired" | "partial" | "not yet";

export type WiredItem = {
  area: string;
  state: WiredState;
  note: string;
};

export const TEST_BUILD_LABEL = "NSH test build";

export const WIRED: readonly WiredItem[] = [
  { area: "Connecting", state: "wired", note: "Finds the server your OpenChamber app runs on this Mac (its settings file, read only) and signs in with its UI password; the first-run screen shows only when that fails. The app menu has Change server." },
  { area: "Own server", state: "not yet", note: "This build is a client of an OpenChamber server that is already running; it starts no server or OpenCode of its own. The first-run screen keeps the finished app's wording, so its OpenCode install step does not apply here." },
  { area: "Main layout", state: "partial", note: "The real shell: sidebar, header, chat column, context panel rail. Parts fed by packages/ui modules not yet proven for NSH show empty." },
  { area: "Sidebar", state: "partial", note: "Projects, worktrees and session rows from the server, expand into subsessions. Not yet: content search, folders, pins, server ordering." },
  { area: "Chat", state: "partial", note: "Live transcript with streaming answers. Not yet: search results, timeline list, font scale." },
  { area: "Composer", state: "partial", note: "The real composer: send, agent, model and effort, attachments, @-mentions. Not yet: Stop, follow-up queue, permission mode, goal, dictation, file and command completion." },
  { area: "New session", state: "partial", note: "The draft screen with project and worktree targets. Not yet: branches, spaces, machines, presets." },
  { area: "Settings", state: "partial", note: "Opens from the sidebar; Git identities and providers show real data, most other pages mount empty for now." },
  { area: "Git panel", state: "partial", note: "Status, branches, stage, commit, fetch and pull, stashes, diffs in the wide layout." },
  { area: "Terminal", state: "partial", note: "Tabs open and close against the server, but live output does not flow yet." },
  { area: "Files", state: "partial", note: "The file tree of the panel folder, upload and drop. Not yet: folders expanding, the editor (it shows its hint), search, create, rename, delete." },
  { area: "Command palette", state: "partial", note: "Sessions, projects, settings pages and the commands whose actions work. Not yet: theme cycling, pin, copy id, extension commands." },
  { area: "Desktop shell", state: "partial", note: "Menu, tray, notifications, zoom, keep awake and launch at login. Not yet: a second main window, updates." },
  { area: "Mini chat", state: "partial", note: "Opens the chat of the main window and follows it. Not yet: a new chat of its own." },
  { area: "Browser panel, SSH machines, mobile layout", state: "not yet", note: "Not in this build." },
];
