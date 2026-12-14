import type { MiniChatConfig } from "@/apps/miniChatConfig";
import type { Session } from "@/lib/opencode/model";

export const miniDirectory = "/workspace/mini-chat";
export const miniId = "ses_fixture_mini_chat";
export const miniSession: Session = {
  id: miniId, projectID: "mini-project", directory: miniDirectory, title: "Mini Chat fixture",
  cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 },
};

export const miniModes = ["session", "draft", "project-draft", "missing"] as const;
export type MiniMode = (typeof miniModes)[number];

export const miniConfigs = {
  session: { mode: "session", sessionId: miniId, directory: miniDirectory, projectId: null },
  draft: { mode: "draft", sessionId: null, directory: null, projectId: null },
  "project-draft": { mode: "draft", sessionId: null, directory: miniDirectory, projectId: "mini-project" },
  missing: { mode: "session", sessionId: "ses_missing_mini_chat", directory: miniDirectory, projectId: null },
} satisfies Record<MiniMode, MiniChatConfig>;
