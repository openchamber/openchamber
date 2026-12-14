import type { ContentSearchStatus } from "@/hooks/useConversationSearch";
import type { SearchScope } from "@/lib/search/omniQuery";

export type SearchStatusMarkState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  locale?: "ar";
  props: { status: ContentSearchStatus; scope?: SearchScope };
  message?: "error" | "errorMessagesOnly" | "failed" | "failedMessagesOnly";
};

const ready = { kind: "ready", indexing: null, lifecycleComplete: true, hasMore: false } as const;
const indexing = { done: 2, total: 9 };

function state(
  name: string,
  status: ContentSearchStatus,
  scope?: SearchScope,
  message?: SearchStatusMarkState["message"],
): SearchStatusMarkState {
  return { id: `search-status-mark-${name}`, width: 320, direction: "ltr", props: { status, scope }, message };
}

export const searchStatusMarkStates: readonly SearchStatusMarkState[] = [
  state("idle", { kind: "idle" }),
  state("off", { kind: "off" }),
  state("unsupported", { kind: "unsupported" }),
  state("too-short", { kind: "too-short" }),
  state("loading", { kind: "loading" }),
  state("ready", ready),
  state("indexing", { ...ready, indexing }),
  state("incomplete", { ...ready, lifecycleComplete: false }),
  state("error", { kind: "error" }, undefined, "error"),
  state("user-error", { kind: "error" }, "user", "errorMessagesOnly"),
  state("assistant-failed", { kind: "failed" }, "assistant", "failedMessagesOnly"),
  state("page-error", { ...ready, pageError: true, indexing, lifecycleComplete: false, hasMore: true }, "titles", "error"),
  { ...state("narrow", { kind: "failed" }, "everything", "failed"), width: 160 },
  { ...state("rtl", { kind: "error" }, "reasoning", "errorMessagesOnly"), direction: "rtl", locale: "ar" },
];
