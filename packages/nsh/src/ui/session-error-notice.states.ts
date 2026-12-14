import type { Message, Part, Session, StructuredError } from "@/lib/opencode/model";

import type { SessionErrorNoticeProps } from "./session-error-notice";

export type SessionErrorNoticeState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Omit<SessionErrorNoticeProps, "testID" | "refetchSessionMessages" | "onShowOpenCodeStatus" | "lastMessage" | "storedFailure"> & {
    directoryHistory?: {
      session: readonly Session[];
      message: Readonly<Record<string, readonly Message[] | undefined>>;
      part: Readonly<Record<string, readonly Part[] | undefined>>;
    };
  };
  visible: boolean;
};

const directory = "/session-error-notice";
const tokens = { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } };
const idle = { type: "idle" } as const;
const body = '{"code":429,"message":"Rate limit reached"}';
const quota: StructuredError = { type: "provider", message: "Quota exceeded" };
const reported = { time: 3_000, error: { name: "ProviderError", message: "Rate limit reached", responseBody: body } };
const prompt = (sessionID: string): Message => ({ id: `${sessionID}-prompt`, sessionID, role: "user", time: { created: 1_000 } });
const transcriptReply = (sessionID: string, error?: StructuredError): Message => ({
  id: `${sessionID}-reply`, sessionID, role: "assistant", time: { created: 2_000, completed: 4_000 },
  agent: "build", providerID: "provider", modelID: "model", cost: 0, tokens, error,
});
const record = (sessionID: string, outcome: "failed" | "interrupted", error?: StructuredError): Message => ({
  id: `${sessionID}-idle`, sessionID, role: "idle", time: { created: 5_000 }, outcome, error,
});
const session = (id: string, outcome?: Session["outcome"], parentID?: string): Session => ({
  id, directory, projectID: "reference", title: id, cost: 0, tokens, time: { created: 1_000, updated: 5_000 }, outcome, parentID,
});

export const sessionErrorNoticeLayout = { width: 510, gap: 12, padding: 16 };

function state(
  name: string,
  props: Partial<SessionErrorNoticeState["props"]>,
  width = sessionErrorNoticeLayout.width,
  direction: SessionErrorNoticeState["direction"] = "ltr",
  visible = true,
): SessionErrorNoticeState {
  const id = `session-error-notice-${name}`;
  return { id, width, direction, visible, props: { sessionId: name, directory, ...props } };
}

function history(sessionId: string, messages: Message[], outcome?: Session["outcome"]) {
  return { session: [session(sessionId, outcome)], message: { [sessionId]: messages }, part: {} };
}

const childError: Part = {
  id: "parent-tool", messageID: "parent-reply", sessionID: "parent", type: "tool", callID: "call", tool: "task",
  state: { status: "error", input: {}, error: " The child agent disconnected. ", metadata: { sessionID: "child" }, time: { start: 2_000, end: 3_000 } },
};

export const sessionErrorNoticeStates: readonly SessionErrorNoticeState[] = [
  state("diagnostics", { status: idle, latestError: { time: 3_000 }, diagnosticDialogAvailable: true }),
  state("response", { status: idle, latestError: reported, diagnosticDialogAvailable: true }),
  state("no-details", { status: idle, latestError: { time: 3_000, error: { name: "ProviderError", message: null } } }),
  state("recorded", { status: idle, directoryHistory: history("recorded", [
    prompt("recorded"), transcriptReply("recorded"), record("recorded", "failed", quota),
  ], "failed") }),
  state("reported-over-recorded", { status: idle, latestError: reported, directoryHistory: history("reported-over-recorded", [
    prompt("reported-over-recorded"), record("reported-over-recorded", "failed", quota),
  ], "failed") }),
  state("interrupted", { status: idle, directoryHistory: history("interrupted", [
    prompt("interrupted"), record("interrupted", "failed", quota), record("interrupted", "interrupted"),
  ], "interrupted") }),
  state("child", {
    status: idle,
    directoryHistory: {
      session: [session("child", "failed", "parent"), session("parent")],
      message: { child: [prompt("child")], parent: [transcriptReply("parent")] },
      part: { "parent-reply": [childError] },
    },
  }),
  state("long", {
    status: idle,
    latestError: { time: 3_000, error: {
      name: null,
      message: `Server timed out.\nNo reply started.\n\n\n\n\n${"The provider did not respond. ".repeat(35).trim()}`,
    } },
  }),
  state("unanswered", { statusSnapshotReady: true, directoryHistory: history("unanswered", [prompt("unanswered")]) }),
  state("narrow", {
    statusSnapshotReady: true,
    latestError: { time: 3_000, error: { name: null, message: "Model unavailable." } },
  }, 265),
  state("rtl", {
    status: idle,
    latestError: { time: 3_000, error: { name: null, message: "انتهت مهلة الاتصال." } },
  }, 360, "rtl"),
  state("empty", {}, 510, "ltr", false),
  state("loading", { latestError: reported }, 510, "ltr", false),
  state("busy", { status: { type: "busy" }, latestError: reported, statusSnapshotReady: true }, 510, "ltr", false),
  state("stale", { status: idle, latestError: reported, directoryHistory: history("stale", [
    record("stale", "failed", quota), transcriptReply("stale"),
  ], "failed") }, 510, "ltr", false),
  state("inline", { status: idle, latestError: { ...reported, time: 5_000 }, directoryHistory: history("inline", [
    transcriptReply("inline", quota), record("inline", "failed", quota),
  ], "failed") }, 510, "ltr", false),
];
