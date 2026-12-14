import type { Metadata, Session, SessionStatus } from "@/lib/opencode/model";

type SessionReviewHintRowState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    sessionId: string | null;
    directory?: string;
    session?: Session;
    status?: SessionStatus;
  };
};

const directory = "/review-hint-fixture";
const sessionId = "ses_review_hint";

function session(metadata: Metadata, idle = 100): Session {
  return {
    id: sessionId,
    projectID: "review-hint-fixture",
    directory,
    title: "Review hint fixture",
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 200, idle },
    metadata,
  };
}

const reviewOffer = { at: 150 };
const base = {
  sessionId,
  directory,
  session: session({ openchamber: { reviewOffer } }),
  status: { type: "idle" },
} satisfies SessionReviewHintRowState["props"];

function frame(
  name: string,
  props: Partial<SessionReviewHintRowState["props"]> = {},
  width = 520,
  direction: SessionReviewHintRowState["direction"] = "ltr",
): SessionReviewHintRowState {
  const input = { ...base, ...props };
  const frameDirectory = `${directory}/${name}`;
  return {
    id: `session-review-hint-row-${name}`,
    width,
    direction,
    props: {
      ...input,
      directory: input.directory ? frameDirectory : undefined,
      session: input.session && { ...input.session, directory: frameDirectory },
    },
  };
}

export const sessionReviewHintRowLocale = "de";

export const sessionReviewHintRowStates: readonly SessionReviewHintRowState[] = [
  frame("base"),
  frame("narrow", {}, 265),
  frame("rtl", { status: undefined }, 520, "rtl"),
  frame("busy", { status: { type: "busy" } }),
  frame("no-session-id", { sessionId: null }),
  frame("no-directory", { directory: undefined }),
  frame("no-session", { session: undefined }),
  frame("no-offer", { session: session({}) }),
  frame("stale", { session: session({ openchamber: { reviewOffer } }, 200) }),
  frame("done-hint", { session: session({ openchamber: { reviewOffer, work: { state: "open", suggestDoneAt: 150 } } }) }),
];
