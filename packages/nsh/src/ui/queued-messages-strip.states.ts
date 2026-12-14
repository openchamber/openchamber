import type { MessageQueueTarget, QueuedMessage } from "@/stores/messageQueueStore";

export type QueuedMessagesStripState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  messages: readonly QueuedMessage[];
  props: {
    target: MessageQueueTarget | null;
    composerAgentName: string | null | undefined;
  };
};

const queued = (id: string, content: string, extra: Partial<QueuedMessage> = {}): QueuedMessage => ({
  id,
  content,
  text: content,
  createdAt: 1,
  ...extra,
});

const asAgent = (agent: string): Partial<QueuedMessage> => ({ sendConfig: { providerID: "p", modelID: "m", agent } });

const LONG =
  "After the migration lands, rerun the whole behavior net on Windows and Linux and post the failures with their logs in the pull request";

const state = (
  id: string,
  messages: readonly QueuedMessage[],
  extra: { width?: number; direction?: "ltr" | "rtl"; composerAgentName?: string | null; target?: boolean } = {},
): QueuedMessagesStripState => ({
  id,
  width: extra.width ?? 480,
  direction: extra.direction ?? "ltr",
  messages,
  props: {
    target: extra.target === false ? null : { runtimeKey: "local", directory: "/repo", sessionId: `ses_${id}` },
    composerAgentName: extra.composerAgentName === undefined ? "plan" : extra.composerAgentName,
  },
});

export const queuedMessagesStripStates: readonly QueuedMessagesStripState[] = [
  state("queued-strip-empty", []),
  state("queued-strip-no-target", [queued("q1", "Also pull main")], { target: false }),
  state("queued-strip-single", [queued("q1", "Also pull main")]),
  state("queued-strip-single-agent", [queued("q1", "Run the release checks", asAgent("build"))]),
  state("queued-strip-same-agent", [queued("q1", "Write the release notes", asAgent("plan"))]),
  state("queued-strip-goal", [queued("q1", "Ship the native composer", { goal: { objective: "Ship it", tokenBudget: null } })]),
  state("queued-strip-scheduled", [queued("q1", "Nightly dependency audit", { scheduledTask: { projectId: "prj", taskId: "task" } })]),
  state("queued-strip-empty-text", [queued("q1", "")]),
  state("queued-strip-long", [queued("q1", LONG, asAgent("build"))]),
  state("queued-strip-several", [
    queued("q1", "First", asAgent("build")),
    queued("q2", "Second"),
    queued("q3", "Third", { goal: { tokenBudget: 20_000 } }),
  ]),
  state("queued-strip-narrow", [queued("q1", LONG, asAgent("build"))], { width: 240 }),
  state("queued-strip-rtl", [queued("q1", "اسحب التغييرات من الفرع الرئيسي", asAgent("build"))], { direction: "rtl" }),
];
