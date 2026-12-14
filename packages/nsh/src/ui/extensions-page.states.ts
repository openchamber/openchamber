import type { InstalledGuest, UnreadableGuest } from "@/lib/guests/types";

export type ExtensionsPageState = { id: string; width: number; direction: "ltr" | "rtl" };

export const EXTENSIONS_GUESTS: InstalledGuest[] = [
  {
    id: "jira-bridge",
    name: "Jira Bridge",
    icon: "ri:bug",
    entry: "index.html",
    version: "1.2.0",
    source: "git",
    path: "/home/dev/.openchamber/extensions/jira-bridge",
    enabled: true,
    capabilities: { requested: ["network"], granted: ["network"] },
    update: { version: "1.3.0" },
  },
  {
    id: "matrix-bridge",
    name: "Matrix Bridge",
    icon: "ri:chat-3",
    version: "0.4.1",
    source: "path",
    path: "/home/dev/projects/matrix-bridge",
    enabled: false,
    capabilities: { requested: [], granted: [] },
  },
  {
    id: "slack-notify",
    name: "Slack Notify for every release channel and the on-call rotation",
    icon: "ri:notification-3",
    entry: "index.html",
    version: "2.0.0",
    source: "zip",
    path: "/home/dev/.openchamber/extensions/slack-notify",
    enabled: true,
    capabilities: { requested: ["network", "sessions"], granted: [] },
  },
  {
    id: "git-panel",
    name: "Git Panel",
    icon: "ri:git-branch",
    entry: "index.html",
    source: "bundled",
    enabled: true,
    capabilities: { requested: [], granted: [] },
  },
];

export const EXTENSIONS_UNREADABLE: UnreadableGuest[] = [{ id: "broken-ext", name: null, builtIn: false }];

export const extensionsPageStates: readonly ExtensionsPageState[] = [
  { id: "extensions-page", width: 760, direction: "ltr" },
  { id: "extensions-page-narrow", width: 360, direction: "ltr" },
  { id: "extensions-page-rtl", width: 760, direction: "rtl" },
];
