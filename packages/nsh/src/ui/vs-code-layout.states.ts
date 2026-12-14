import type { Session } from "@/lib/opencode/model";

export const vscodeRoot = "/workspace/chats";
export const vscodeSession = (id: "first" | "second"): Session => ({
  id, title: id === "first" ? "First chat" : "Second chat", directory: `${vscodeRoot}/${id}`, projectID: "global", time: { created: 1, updated: 2 },
  cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
});
export const first = vscodeSession("first");
export const second = vscodeSession("second");
export const refused = "server refused";

type State = {
  id: string; width: number; dir: "ltr" | "rtl"; mode: "editor" | "sidebar"; only: boolean; sidebarOpen: boolean;
  session: "first" | "second" | null; draft: boolean; target: boolean; failure: boolean; reserved: boolean; fits: boolean; enabled: boolean; archived: boolean;
};
const state = (id: string, change: Partial<State> = {}): State => ({
  id: `vs-code-layout-${id}`, width: 720, dir: "ltr", mode: "editor", only: false, sidebarOpen: true,
  session: "first", draft: false, target: false, failure: false, reserved: false, fits: true, enabled: false, archived: false, ...change,
});
export const vscodeLayoutStates = [
  state("base"), state("initial", { session: null, target: true }), state("draft", { session: null, draft: true }), state("empty", { session: null }),
  state("rename-failure", { failure: true }), state("compact-chat", { mode: "sidebar", width: 420 }),
  state("compact-list", { mode: "sidebar", width: 340, session: null }), state("sessions-only", { mode: "sidebar", only: true, width: 1100 }),
  state("expanded", { mode: "sidebar", width: 1040 }), state("expanded-hidden", { mode: "sidebar", width: 1040, sidebarOpen: false }),
  state("archived", { mode: "sidebar", only: true, archived: true }),
  state("overlay", { fits: false, enabled: true }), state("work-status", { reserved: true, enabled: true, width: 1040 }),
  state("rtl", { mode: "sidebar", width: 1040, dir: "rtl" }),
];
export const vscodeLayoutState = (id: string) => vscodeLayoutStates.find((candidate) => candidate.id === id) ?? vscodeLayoutStates[0];
