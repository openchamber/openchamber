import type { ToolPart, ToolState } from "@/lib/opencode/model";

export const toolRowBodyLocale = "ar";
export const toolRowBodyError = "The workspace's selected build configuration could not be read.";
export const toolRowBodyProgress = { status: "loading", showProgress: true } as const;

type CompletionState = "whole" | "loading-quiet" | "loading-progress" | "failed";

export type ToolRowBodyState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  completion: CompletionState;
  props: {
    part: ToolPart;
    state: ToolState;
    currentDirectory: string;
    isExpanded: boolean;
    presentation: null;
    headerActionsSlot: null;
  };
};

function row(
  name: string,
  completion: CompletionState,
  options: { width?: number; direction?: "ltr" | "rtl"; tool?: string; state?: ToolState } = {},
): ToolRowBodyState {
  const id = `tool-row-body-${name}`;
  const state = options.state ?? { status: "pending", input: {}, raw: "" };
  return {
    id,
    width: options.width ?? 420,
    direction: options.direction ?? "ltr",
    completion,
    props: {
      part: { type: "tool", id, callID: `call-${id}`, sessionID: "ses_fixture", messageID: "msg_fixture", tool: options.tool ?? "fixture_tool", state },
      state,
      currentDirectory: "/fixture",
      isExpanded: true,
      presentation: null,
      headerActionsSlot: null,
    },
  };
}

export const toolRowBodyStates = [
  row("whole", "whole", { tool: "question" }),
  row("whole-empty", "whole"),
  row("whole-error", "whole", { width: 500, state: { status: "error", input: {}, error: toolRowBodyError, time: { start: 1, end: 2 } } }),
  row("loading-quiet", "loading-quiet"),
  row("loading-progress", "loading-progress"),
  row("failed", "failed"),
  row("narrow", "failed", { width: 240 }),
  row("rtl", "failed", { direction: "rtl" }),
] as const;

export function initialToolRowCompletion(state: ToolRowBodyState, retry: () => void) {
  switch (state.completion) {
    case "whole": return { status: "whole" } as const;
    case "loading-quiet": return { status: "loading", showProgress: false } as const;
    case "loading-progress": return toolRowBodyProgress;
    case "failed": return { status: "failed", retry } as const;
  }
}
