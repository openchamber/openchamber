import type { MobileCommentDraft } from "@/components/chat/composer/comment/mobileCommentDraft";

export const composerDirectory = "/composer-fixture";
export const composerSession = "session-composer-fixture";
export const composerProject = { id: "composer-project", path: composerDirectory, label: "Review workspace", kind: "project" as const };
export const baseBranch = { value: composerDirectory, label: "main" };
export const draftText = "Prepare the release notes";
export const initialBtw = { agent: undefined, model: null, variant: null };
export const emptyBtwPanel = { parentPromoted: false, btwSessionId: null, btwDirectory: null, pending: false, creating: false, collapsed: false, boundaryMessageID: null };
export const commentDraft = {
  status: "open", scope: { runtimeKey: "fixture", directory: composerDirectory, sessionKey: composerSession },
  quote: { plainText: "A line from the review", markdownText: "A line from the review", messageId: "quote" },
  text: "Please expand on this", generation: 1,
} satisfies MobileCommentDraft;
export const composerButtonClass = "h-8 w-8 shrink-0 items-center justify-center text-foreground";
export const composerIconClass = "size-[18px]";
export const composerThemeRadius = 18;

export type ComposerFormState = {
  id: string;
  width?: number;
  mobile?: boolean;
  expanded?: boolean;
  empty?: boolean;
  noSession?: boolean;
  shell?: boolean;
  draft?: "project" | "chat" | "unavailable";
  vscode?: boolean;
  exitDraft?: boolean;
  dropping?: "files" | "mention";
  paste?: "text" | "documents";
  history?: boolean;
  selection?: boolean;
  recording?: boolean;
  btw?: boolean;
  busy?: boolean;
  waiting?: boolean;
  firstSend?: boolean;
  comment?: boolean;
  rtl?: boolean;
};
const cases: readonly ComposerFormState[] = [
  { id: "base" },
  { id: "empty", empty: true },
  { id: "no-session", noSession: true, empty: true },
  { id: "shell", shell: true },
  { id: "desktop-expanded", expanded: true },
  { id: "desktop-draft", draft: "project" },
  { id: "chat-draft", draft: "chat" },
  { id: "unavailable-draft", draft: "unavailable" },
  { id: "exiting-draft", draft: "project", exitDraft: true },
  { id: "vscode", vscode: true },
  { id: "mobile-pill", mobile: true, width: 380 },
  { id: "mobile-pending", mobile: true, firstSend: true, width: 380 },
  { id: "mobile-expanded", mobile: true, expanded: true, width: 380 },
  { id: "mobile-comment", mobile: true, comment: true, width: 380 },
  { id: "mobile-draft", mobile: true, draft: "project", width: 380 },
  { id: "mobile-selection-recording", mobile: true, selection: true, recording: true, width: 380 },
  { id: "selection", selection: true },
  { id: "btw", btw: true },
  { id: "paste-text", paste: "text" },
  { id: "paste-documents", paste: "documents", mobile: true, expanded: true, width: 380 },
  { id: "drop-files", dropping: "files" },
  { id: "drop-mention", dropping: "mention" },
  { id: "history", history: true },
  { id: "queue", busy: true },
  { id: "waiting", waiting: true },
  { id: "rtl", rtl: true, mobile: true, expanded: true, width: 320 },
];
export const composerFormState = (name: string) => cases.find((entry) => entry.id === name) ?? cases[0];
export const initialText = (state: ComposerFormState) => state.empty ? "" : state.shell ? "git status" : state.rtl ? "حضّر ملاحظات الإصدار" : draftText;
