import type { PermissionRequest } from "@/lib/opencode/model";
import type { PermissionFilePreview, PermissionShortcutHints, PermissionSummary } from "./permission-card";

export type PermissionCardFixtureKind = "default" | "offline" | "shortcuts";

export type PermissionLifted = {
  summary: PermissionSummary;
  isShellAction: boolean;
  visiblePatterns: string[];
  filePreviews: PermissionFilePreview[];
  canSave: boolean;
  savePatterns: string[];
};

export type PermissionCardState =
  | { id: string; kind: "card"; width: number; direction: "ltr" | "rtl"; permission: PermissionRequest; lifted: PermissionLifted }
  | { id: string; kind: "actions"; width: number; direction: "ltr" | "rtl"; variant: "inline" | "dock"; isResponding: boolean; permission: PermissionRequest; lifted: PermissionLifted };

const request = (id: string, rest: Omit<PermissionRequest, "id" | "sessionID">): PermissionRequest => ({ id, sessionID: "session-1", ...rest });

const BASH = request("bash", {
  action: "bash",
  resources: ["git status *"],
  save: ["git status *"],
  metadata: { command: "git status --short", description: "Show working tree changes", cwd: "/repo", timeout: 120000 },
});
const BASH_LIFTED: PermissionLifted = {
  summary: { titleKey: "chat.permissionCard.summary.shell", targets: [], metadataExplained: true },
  isShellAction: true,
  visiblePatterns: ["git status *"],
  filePreviews: [],
  canSave: true,
  savePatterns: ["git status *"],
};

const READ = request("read", { action: "read", resources: ["/repo/src/lib/session.ts"], save: ["/repo/src/*"], metadata: {} });
const READ_LIFTED: PermissionLifted = {
  summary: { titleKey: "chat.permissionCard.summary.read", targets: [{ value: "/repo/src/lib/session.ts", isPath: true }], metadataExplained: true },
  isShellAction: false,
  visiblePatterns: ["/repo/src/lib/session.ts"],
  filePreviews: [],
  canSave: true,
  savePatterns: ["/repo/src/*"],
};

const EXTERNAL = request("external", {
  action: "external_directory",
  resources: ["/home/me/.config/app/themes/*"],
  save: ["/home/me/.config/app/themes/*"],
  metadata: { filepath: "/home/me/.config/app/themes/jade.json", parentDir: "/home/me/.config/app/themes" },
});
const EXTERNAL_LIFTED: PermissionLifted = {
  summary: { titleKey: "chat.permissionCard.summary.externalDirectory", targets: [{ value: "/home/me/.config/app/themes", isPath: true, file: "jade.json" }], metadataExplained: true },
  isShellAction: false,
  visiblePatterns: ["/home/me/.config/app/themes/*"],
  filePreviews: [],
  canSave: true,
  savePatterns: ["/home/me/.config/app/themes"],
};

const GREP = request("grep", { action: "grep", resources: ["TODO"], metadata: { path: "src" } });
const GREP_LIFTED: PermissionLifted = {
  summary: { titleKey: "chat.permissionCard.summary.grep", targets: [{ value: "TODO", isPath: false }], metadataExplained: true, scope: "src" },
  isShellAction: false,
  visiblePatterns: ["TODO"],
  filePreviews: [],
  canSave: false,
  savePatterns: [],
};

const GENERIC = request("generic", { action: "mcp_lookup", resources: [], metadata: { query: 1 } });
const GENERIC_LIFTED: PermissionLifted = {
  summary: { titleKey: "chat.permissionCard.summary.tool", tool: "mcp_lookup", targets: [], metadataExplained: false },
  isShellAction: false,
  visiblePatterns: [],
  filePreviews: [],
  canSave: false,
  savePatterns: [],
};

const EDIT = request("edit", { action: "edit", resources: ["/repo/src/a.ts"], metadata: { files: [{ file: "/repo/src/a.ts", patch: "@@ -1 +1 @@\n-old\n+new" }] } });
const EDIT_LIFTED: PermissionLifted = {
  summary: { titleKey: "chat.permissionCard.summary.edit", targets: [{ value: "/repo/src/a.ts", isPath: true }], metadataExplained: true },
  isShellAction: false,
  visiblePatterns: ["/repo/src/a.ts"],
  filePreviews: [{ file: "/repo/src/a.ts", patch: "@@ -1 +1 @@\n-old\n+new" }],
  canSave: false,
  savePatterns: [],
};

const MANY = request("many", { action: "read", resources: ["/repo/a.ts"], save: ["/repo/a/*", "/repo/b/*", "/repo/c/*"], metadata: {} });
const MANY_LIFTED: PermissionLifted = { ...READ_LIFTED, summary: { ...READ_LIFTED.summary, targets: [{ value: "/repo/a.ts", isPath: true }] }, savePatterns: ["/repo/a/*", "/repo/b/*", "/repo/c/*"] };

const ANY = request("any", { action: "bash", resources: ["*"], save: ["*"], metadata: { command: "ls" } });
const ANY_LIFTED: PermissionLifted = { ...BASH_LIFTED, visiblePatterns: ["*"], savePatterns: [] };

export const permissionCardStates: readonly PermissionCardState[] = [
  { id: "permission-card-bash", kind: "card", width: 560, direction: "ltr", permission: BASH, lifted: BASH_LIFTED },
  { id: "permission-card-read", kind: "card", width: 560, direction: "ltr", permission: READ, lifted: READ_LIFTED },
  { id: "permission-card-external", kind: "card", width: 560, direction: "ltr", permission: EXTERNAL, lifted: EXTERNAL_LIFTED },
  { id: "permission-card-grep", kind: "card", width: 560, direction: "ltr", permission: GREP, lifted: GREP_LIFTED },
  { id: "permission-card-generic", kind: "card", width: 560, direction: "ltr", permission: GENERIC, lifted: GENERIC_LIFTED },
  { id: "permission-card-edit", kind: "card", width: 560, direction: "ltr", permission: EDIT, lifted: EDIT_LIFTED },
  { id: "permission-card-held", kind: "card", width: 560, direction: "ltr", permission: { ...GREP, id: "held", message: "Held by safety net · deletes_data" }, lifted: GREP_LIFTED },
  { id: "permission-card-message", kind: "card", width: 560, direction: "ltr", permission: { ...READ, id: "message", message: "The agent wants to read the session loader before it changes the cache rules." }, lifted: READ_LIFTED },
  { id: "permission-card-narrow", kind: "card", width: 300, direction: "ltr", permission: BASH, lifted: BASH_LIFTED },
  { id: "permission-card-rtl", kind: "card", width: 560, direction: "rtl", permission: READ, lifted: READ_LIFTED },
  { id: "permission-card-inline", kind: "actions", width: 560, direction: "ltr", variant: "inline", isResponding: false, permission: BASH, lifted: BASH_LIFTED },
  { id: "permission-card-inline-responding", kind: "actions", width: 560, direction: "ltr", variant: "inline", isResponding: true, permission: BASH, lifted: BASH_LIFTED },
  { id: "permission-card-inline-no-save", kind: "actions", width: 560, direction: "ltr", variant: "inline", isResponding: false, permission: GREP, lifted: GREP_LIFTED },
  { id: "permission-card-inline-many", kind: "actions", width: 560, direction: "ltr", variant: "inline", isResponding: false, permission: MANY, lifted: MANY_LIFTED },
  { id: "permission-card-inline-any", kind: "actions", width: 560, direction: "ltr", variant: "inline", isResponding: false, permission: ANY, lifted: ANY_LIFTED },
  { id: "permission-card-dock", kind: "actions", width: 560, direction: "ltr", variant: "dock", isResponding: false, permission: BASH, lifted: BASH_LIFTED },
  { id: "permission-card-dock-responding", kind: "actions", width: 560, direction: "ltr", variant: "dock", isResponding: true, permission: BASH, lifted: BASH_LIFTED },
  { id: "permission-card-dock-no-save", kind: "actions", width: 560, direction: "ltr", variant: "dock", isResponding: false, permission: GREP, lifted: GREP_LIFTED },
  { id: "permission-card-dock-many", kind: "actions", width: 560, direction: "ltr", variant: "dock", isResponding: false, permission: MANY, lifted: MANY_LIFTED },
  { id: "permission-card-dock-rtl", kind: "actions", width: 560, direction: "rtl", variant: "dock", isResponding: false, permission: READ, lifted: READ_LIFTED },
];

export const permissionCardOfflineStates: readonly PermissionCardState[] = [
  { id: "permission-card-offline-inline", kind: "actions", width: 560, direction: "ltr", variant: "inline", isResponding: false, permission: BASH, lifted: BASH_LIFTED },
  { id: "permission-card-offline-dock", kind: "actions", width: 560, direction: "ltr", variant: "dock", isResponding: false, permission: BASH, lifted: BASH_LIFTED },
];

export const permissionCardShortcutStates: readonly PermissionCardState[] = [
  { id: "permission-card-shortcuts-inline", kind: "actions", width: 560, direction: "ltr", variant: "inline", isResponding: false, permission: ANY, lifted: ANY_LIFTED },
  { id: "permission-card-shortcuts-dock", kind: "actions", width: 560, direction: "ltr", variant: "dock", isResponding: false, permission: ANY, lifted: ANY_LIFTED },
  { id: "permission-card-shortcuts-patterns", kind: "actions", width: 560, direction: "ltr", variant: "dock", isResponding: false, permission: BASH, lifted: BASH_LIFTED },
];

export const SHORTCUT_OVERRIDES = { permission_allow_once: "y", permission_allow_always: "a", permission_deny: "n" } as const;

export const SHORTCUT_HINTS: PermissionShortcutHints = { permission_allow_once: "Y", permission_allow_always: "A", permission_deny: "N" };

export const permissionCardStatesOf = {
  default: permissionCardStates,
  offline: permissionCardOfflineStates,
  shortcuts: permissionCardShortcutStates,
} satisfies Record<PermissionCardFixtureKind, readonly PermissionCardState[]>;
