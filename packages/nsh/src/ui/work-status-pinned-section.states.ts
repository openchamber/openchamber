import type { Part, Session, UserMessage } from "@/lib/opencode/model";

export const WORK_STATUS_PINNED_DIRECTORY = "/workspace/openchamber";

export type WorkStatusPinnedSectionState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  source: "directory" | "global";
  session: Session;
  parts: Record<string, Part[]>;
  inFlight?: string;
  unpinFails?: boolean;
  props: {
    sessionId: string | null;
    directory: string | null;
  };
};

type Pin = { id: string; createdAt: number };

const sessionWith = (id: string, pins: readonly Pin[], options: { created?: number; parentID?: string } = {}): Session => {
  const session: Session = {
    id,
    projectID: "project",
    directory: WORK_STATUS_PINNED_DIRECTORY,
    title: id,
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: options.created ?? 1, updated: options.created ?? 1 },
    metadata: {
      openchamber: {
        context_obligatory_messages: pins.map((pin) => ({ id: pin.id, createdAt: pin.createdAt, role: "user" })),
      },
    },
  };
  if (options.parentID) session.parentID = options.parentID;
  return session;
};

const textPart = (sessionID: string, messageID: string, text: string): Part[] => [
  { id: `${messageID}_text`, sessionID, messageID, type: "text", text },
];

const state = (
  id: string,
  sessionId: string,
  pins: readonly Pin[],
  texts: Record<string, { text: string; sessionID?: string }>,
  options: { width?: number; direction?: "ltr" | "rtl"; source?: "directory" | "global"; inFlight?: string; unpinFails?: boolean; created?: number; parentID?: string } = {},
): WorkStatusPinnedSectionState => ({
  id,
  width: options.width ?? 320,
  direction: options.direction ?? "ltr",
  source: options.source ?? "directory",
  session: sessionWith(sessionId, pins, { created: options.created, parentID: options.parentID }),
  parts: Object.fromEntries(Object.entries(texts).map(([messageID, entry]) => [messageID, textPart(entry.sessionID ?? sessionId, messageID, entry.text)])),
  inFlight: options.inFlight,
  unpinFails: options.unpinFails,
  props: { sessionId, directory: WORK_STATUS_PINNED_DIRECTORY },
});

const REFERENCE_SESSION = "ses_e80c83bb1ffecbp9ZwWXhL0ruD";

const WORK_STATUS_PINNED_FETCHED = new Map<string, Part[]>([
  ["msg_fetched", textPart("ses_pinfetched", "msg_fetched", "Loaded pin text")],
  ["msg_foreign", [
    ...textPart("ses_pinparent", "msg_foreign", "Parent text"),
    ...textPart("ses_pinforeign", "msg_other", "Other message text"),
  ]],
]);

export const fetchPinnedMessage = (sessionId: string, messageID: string): Promise<{ info: UserMessage; parts: Part[] }> => {
  const parts = WORK_STATUS_PINNED_FETCHED.get(messageID);
  return parts
    ? Promise.resolve({ info: { id: messageID, sessionID: sessionId, role: "user", time: { created: 10 } }, parts })
    : Promise.reject(new Error("not found"));
};

const LONG = "Keep the release branch frozen until the signed builds for every platform are uploaded and the notes are reviewed by someone who did not write them";

export const workStatusPinnedSectionStates: readonly WorkStatusPinnedSectionState[] = [
  state("work-status-pinned-section-base", "ses_pinbase", [{ id: "msg_base1", createdAt: 10 }, { id: "msg_base2", createdAt: 20 }], {
    msg_base1: { text: "Ship the fix behind the flag first" },
    msg_base2: { text: "Ask before touching the **public** API" },
  }),
  state("work-status-pinned-section-markdown", "ses_pinmarkdown", [{ id: "msg_markdown", createdAt: 10 }], {
    msg_markdown: { text: "## Plan\n> Use `bun run check`\n```ts\nconst x = 1;\n```\nthen __commit__" },
  }),
  state("work-status-pinned-section-fetched", "ses_pinfetched", [{ id: "msg_fetched", createdAt: 10 }], {}),
  state("work-status-pinned-section-fetched-foreign", "ses_pinforeign", [{ id: "msg_foreign", createdAt: 10 }], {}),
  state("work-status-pinned-section-reference", REFERENCE_SESSION, [{ id: "msg_reference", createdAt: 10 }], {
    msg_reference: { text: `${REFERENCE_SESSION} also done. this is crazy` },
  }),
  state("work-status-pinned-section-unavailable", "ses_pinunavailable", [{ id: "msg_unavailable", createdAt: 10 }], {}),
  state("work-status-pinned-section-long", "ses_pinlong", [{ id: "msg_long", createdAt: 10 }], { msg_long: { text: LONG } }, { unpinFails: true }),
  state("work-status-pinned-section-child", "ses_pinchild", [{ id: "msg_parentpin", createdAt: 5 }, { id: "msg_childpin", createdAt: 110 }], {
    msg_parentpin: { text: "Parent pin", sessionID: "ses_pinparent" },
    msg_childpin: { text: "Child pin" },
  }, { created: 100, parentID: "ses_pinparent" }),
  state("work-status-pinned-section-global", "ses_pinglobal", [{ id: "msg_global", createdAt: 10 }], { msg_global: { text: "Global pin text" } }, { source: "global" }),
  state("work-status-pinned-section-in-flight", "ses_pininflight", [{ id: "msg_inflight", createdAt: 10 }], { msg_inflight: { text: "Jump target that is loading" } }, { inFlight: "msg_inflight" }),
  state("work-status-pinned-section-empty", "ses_pinempty", [], {}),
  state("work-status-pinned-section-narrow", "ses_pinnarrow", [{ id: "msg_narrow", createdAt: 10 }], { msg_narrow: { text: LONG } }, { width: 160 }),
  state("work-status-pinned-section-rtl", "ses_pinrtl", [{ id: "msg_rtl", createdAt: 10 }, { id: "msg_rtlmissing", createdAt: 20 }], {
    msg_rtl: { text: "راجع التغييرات قبل الدمج" },
  }, { direction: "rtl" }),
];
