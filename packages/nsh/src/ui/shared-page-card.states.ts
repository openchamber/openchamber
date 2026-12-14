import type { SharedPage } from "@/components/chat/sharePages/shareDocument";
import type { ToolPart } from "@/lib/opencode/model";
import type { SharePageGroup, ShareRecipient } from "@/lib/share-pages/api";

export type SharedPageCardLoad = "ready" | "loading" | "failed" | "missing";

export type SharedPageCardState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  callId: string;
  load: SharedPageCardLoad;
  group: SharePageGroup | null;
  page: SharedPage;
};

const recipient = (recipientId: string, label: string, status: ShareRecipient["status"], extra: Partial<ShareRecipient> = {}): ShareRecipient => ({
  recipientId, label, delivery: "link", email: null, status, link: null, pin: null, expiresAt: null, opens: [], answeredAt: null, answerSummary: null, error: null, ...extra,
});

const group = (extra: Partial<SharePageGroup>): SharePageGroup => ({
  title: "Release checklist",
  kind: "html",
  expectAnswer: true,
  summary: "Pick the release date and confirm the rollout order.",
  expiresAt: null,
  documentState: "ready",
  message: null,
  plan: null,
  recipients: [recipient("r1", "Olena", "open", { link: "https://share.example/p/1", pin: "4821" }), recipient("r2", "Taras", "cancelled")],
  ...extra,
});

const page: SharedPage = {
  html: "<h1>Release checklist</h1><p>Pick the release date.</p>",
  title: "Release checklist",
  share: { recipients: ["Olena", "Taras"], summary: "Pick the release date and confirm the rollout order." },
};

const state = (id: string, extra: Partial<SharedPageCardState> = {}): SharedPageCardState => ({
  id, width: 420, direction: "ltr", callId: `call_${id}`, load: "ready", group: group({}), page, ...extra,
});

export const sharedPageCardStates: readonly SharedPageCardState[] = [
  state("shared-page-card-base"),
  state("shared-page-card-message", { group: group({ kind: "message", message: "Can you review the rollout plan before Friday?\nThe staging run is green." }) }),
  state("shared-page-card-draft", { group: group({ kind: "message", message: "Draft text for the team", recipients: [recipient("r1", "Olena", "draft")] }) }),
  state("shared-page-card-plan", {
    group: group({
      kind: "plan",
      plan: [
        { id: "s1", title: "Freeze the release branch", detail: "No merges after the freeze except fixes." },
        { id: "s2", title: "Run the staging rollout", detail: null },
        { id: "s3", title: "Ship to everyone", detail: null },
      ],
    }),
  }),
  state("shared-page-card-failed-recipient", { group: group({ recipients: [recipient("r1", "Olena", "failed", { error: "The mail server refused the address" })] }) }),
  state("shared-page-card-loading", { load: "loading", group: null }),
  state("shared-page-card-error", { load: "failed", group: null }),
  state("shared-page-card-missing", { load: "missing", group: null }),
  state("shared-page-card-narrow", { width: 220 }),
  state("shared-page-card-rtl", { direction: "rtl", page: { ...page, title: "قائمة الإصدار" }, group: group({ title: "قائمة الإصدار" }) }),
];

export const toolPartOf = (state: SharedPageCardState): ToolPart => ({
  id: `part_${state.id}`,
  sessionID: "ses_share",
  messageID: "msg_share",
  type: "tool",
  callID: state.callId,
  tool: "render_page",
  state: { status: "completed", input: {}, output: "", time: { start: 1, end: 2 } },
});
