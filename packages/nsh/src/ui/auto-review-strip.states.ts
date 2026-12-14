import type { AutoReviewRun } from "@/stores/useAutoReviewStore";

type AutoReviewStripState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  run?: AutoReviewRun;
  defaultUnfolded?: boolean;
};

const DISPUTE = "The reviewer wants the retry to keep the original request.\n\nThe implementer declined because the request may already have succeeded.";
const LONG_DISPUTE = Array.from({ length: 10 }, () => DISPUTE).join("\n\n");

function state(
  name: string,
  run?: Partial<AutoReviewRun>,
  options: Pick<AutoReviewStripState, "defaultUnfolded"> & Partial<Pick<AutoReviewStripState, "direction" | "width">> = {},
): AutoReviewStripState {
  const id = `auto-review-strip-${name}`;
  return {
    id,
    width: 596,
    direction: "ltr",
    ...options,
    run: run && {
      originalSessionID: `${id}-session`,
      reviewSessionID: `${id}-review`,
      directory: "/reviews",
      status: "running",
      step: "review",
      round: 1,
      maxRounds: 3,
      startedAt: 1,
      updatedAt: 2,
      ...run,
    },
  };
}

export const autoReviewStripStates = [
  state("empty"),
  state("review", {}),
  state("implement", { step: "implement" }),
  state("handoff", { step: "handoff" }),
  state("clean", { status: "clean" }),
  state("disputed", { status: "disputed", dispute: DISPUTE }),
  state("expanded", { status: "disputed", dispute: DISPUTE }, { defaultUnfolded: true }),
  state("long-dispute", { status: "disputed", dispute: LONG_DISPUTE }, { defaultUnfolded: true }),
  state("limit", { status: "limit" }),
  state("failed", { status: "failed" }),
  state("long-error", { status: "failed", error: "The reviewer session was interrupted before it could return findings for the current review round." }),
  state("stopped", { status: "stopped" }),
  state("narrow", { status: "clean" }, { width: 240 }),
  state("rtl", { status: "disputed", dispute: "طلب المراجِع الاحتفاظ بالطلب الأصلي عند إعادة المحاولة." }, { direction: "rtl", defaultUnfolded: true }),
];
