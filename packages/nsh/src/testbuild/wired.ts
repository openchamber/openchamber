import { platform } from "nsh";

import { browserPreviewAvailable } from "../lib/browser/preview-availability";

export type WiredState = "wired" | "partial" | "unchecked" | "not yet";

export type WiredItem = {
  area: string;
  state: WiredState;
  note: string;
};

export const TEST_BUILD_LABEL = "NSH test build";

export const WIRED: readonly WiredItem[] = [
  { area: "How to read this list", state: "partial", note: "\"wired\" was clicked in a packaged Mac app on 27 and 28 December 2026. \"partial\" works with the limit named. \"unchecked\" is built, but nobody has tried it in the packaged Mac app. \"not yet\" is missing." },
  { area: "Own server and data", state: "wired", note: "This build starts its own OpenChamber server and OpenCode and keeps its data in its own folder, apart from your ordinary OpenChamber. After Quit the server keeps running unless \"Keep server running\" is off. A server or OpenCode that stops comes back and the draft stays." },
  { area: "Chat", state: "wired", note: "Streaming answers, tools, Stop, replies, comments on quotes, search in the chat, side chats, formulas, diagrams, images and cards of linked issues and pull requests." },
  { area: "Message field", state: "wired", note: "Agent, model and effort, attachments, pasted files, PDF preview, folded prompts, undo, and text in Latin, Cyrillic, Arabic and Hebrew letters. Misspelled words are marked when spellcheck is on in Settings, Chat." },
  { area: "Typing right after the start", state: platform.os === "windows" ? "partial" : "wired", note: platform.os === "windows"
    ? "Letters typed right after the window opens are kept. Click before the message field is there and some of them can be lost."
    : "Letters typed right after the window opens are kept and go to the message field." },
  { area: "Dictation", state: "partial", note: "Text from a recorded file reaches the message, a note, a todo and a comment. A live microphone was not checked." },
  { area: "Sidebar, pages and search", state: "wired", note: "Projects and chats, Issues and PRs, Scheduled tasks, Archive, Stats, Integrations catalog, search and the command palette." },
  { area: "Files, Git and Terminal", state: "wired", note: "File tree, editor with Vim mode, find, line comments, changed blocks with Revert, changed files, terminal." },
  { area: "Data files", state: platform.os === "windows" ? "unchecked" : "wired", note: "SQLite, Parquet and CSV files over 10 MB open as tables, databases with a list of tables and queries. Up to 100,000 rows are shown, fewer when the rows hold very long text." },
  browserPreviewAvailable
    ? { area: "Browser panel", state: "wired", note: "Pages, sign-in prompts, popups, notes on a page, light and dark, developer tools of a page." }
    : { area: "Browser panel", state: "not yet", note: "The panel is not in this app yet. Links and pages of a dev server open in your browser." },
  { area: "SSH machines and other servers", state: "wired", note: "Add, connect, install OpenChamber there, sign in, chats, files, images, video and sound over SSH, pairing links, and opening a folder in an editor. After a restart a machine needs Connect pressed." },
  { area: "Isolated spaces", state: "wired", note: "Create, chat, open its page and remove." },
  { area: "Windows and mini chat", state: "wired", note: "Several windows, each on its own server, and mini chats." },
  { area: "Settings", state: "wired", note: "Every section opens. About always says \"Up to date\", because this build cannot check for updates." },
  { area: "Download of some tables", state: "unchecked", note: "Saving a table from a card, a UI block or tool output." },
  { area: "Files copied in Finder", state: "unchecked", note: "Pasting a file copied in Finder into the message." },
  { area: "Input methods and dead keys", state: "unchecked", note: "Candidate lists (Chinese, Japanese, Korean) and accents typed with two keys." },
  { area: "Caret on an ordinary display", state: "unchecked", note: "The text caret was checked on a Retina display only." },
  { area: "App developer tools", state: "not yet", note: "The keys for developer tools and memory debugging of the app do nothing. Toggle Memory Debug in the menu opens the Debug Panel." },
  { area: "Signing, updates and installers", state: "not yet", note: "The app has no release signature, does not update itself and comes without an installer." },
];
