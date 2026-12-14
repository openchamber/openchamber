import type { FormRequest, Message, Part } from "@/lib/opencode/model";

export type ChatViewportState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  mode: "transcript" | "placeholder" | "expanded" | "hidden" | "pending";
  mobile?: boolean;
  desktop?: boolean;
  history?: "load" | "loading";
  floatingComposer?: boolean;
  busy?: boolean;
  recap?: boolean;
  occluded?: boolean;
  forms?: boolean;
  error?: boolean;
  rail?: "shown" | "short" | "loading";
  tableExpansion?: boolean;
  count?: number;
};

function state(name: string, overrides: Partial<ChatViewportState> = {}): ChatViewportState {
  return {
    id: `chat-viewport-${name}`, mode: "transcript", width: 620, height: 420, direction: "ltr", ...overrides,
  };
}

const ordinary = state("transcript");
export const chatViewportStates = [
  ordinary,
  state("history", { history: "load" }),
  state("loading-older", { history: "loading" }),
  state("placeholder", { mode: "placeholder" }),
  state("null-placeholder", { mode: "hidden" }),
  state("expanded-desktop", { mode: "expanded", desktop: true }),
  state("pending", { mode: "pending" }),
  state("mobile", { mobile: true, width: 355, history: "load" }),
  state("floating", { floatingComposer: true, recap: true }),
  state("floating-occluded", { floatingComposer: true, recap: true, occluded: true }),
  state("working", { floatingComposer: true, busy: true }),
  state("forms", { forms: true }),
  state("error", { error: true }),
  state("navigator", { rail: "shown" }),
  state("navigator-short", { rail: "short" }),
  state("navigator-loading", { rail: "loading" }),
  state("table", { tableExpansion: true }),
  state("scrollable", { count: 24 }),
  state("narrow", { mobile: true, width: 270, history: "load", floatingComposer: true }),
  state("rtl", { direction: "rtl", width: 360, history: "load" }),
];

export function chatViewportFixtureState(selected?: string) {
  return chatViewportStates.find(({ id }) => id === selected) ?? ordinary;
}

export const chatViewportDirectory = "/workspace/chat";
export const chatViewportRecap = "The release notes are ready for review.";
export const chatViewportError = "The server did not finish this turn.";

type FixtureMessage = { info: Message; parts: Part[] };

export function chatViewportMessages(state: ChatViewportState, sessionId: string): FixtureMessage[] {
  const count = state.count ?? (state.rail === "short" ? 2 : 3);
  const rows = Array.from({ length: count }, (_, index): FixtureMessage => {
    const id = `${sessionId}-message-${index}`;
    return {
      info: { id, sessionID: sessionId, role: "user", time: { created: index + 1 } },
      parts: [{
        id: `${id}-text`, messageID: id, sessionID: sessionId, type: "text",
        text: state.direction === "rtl" ? `مراجعة ملاحظات الإصدار ${index + 1}` : `Review release notes ${index + 1}`,
      }],
    };
  });
  if (state.tableExpansion || state.busy) {
    const id = `${sessionId}-reply`;
    rows.push({
      info: { id, sessionID: sessionId, role: "assistant", time: { created: 10 }, agent: "build", providerID: "fixture", modelID: "fixture" },
      parts: [{
        id: `${id}-text`, messageID: id, sessionID: sessionId, type: "text",
        text: state.tableExpansion ? "| Section | Review |\n| --- | --- |\n| Docs | Ready |" : "Reviewing the notes",
      }],
    });
  }
  return rows;
}

export function chatViewportForm(sessionID: string): FormRequest {
  return { id: "review-form", sessionID, title: "Review scope", fields: [{ key: "docs", title: "Include documentation", type: "boolean" }] };
}
