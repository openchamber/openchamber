import { uiBlockKey } from "@/components/chat/uiBlocks/answer";

import type { ReplyUiBlockProps } from "./reply-ui-block";

export const replyDirectory = "/workspace/reply-ui-block";
export const restoredReplyValue = "Keep the existing draft";
export const invalidReplyCode = 'root = Button("Malformed reply")';

type ReplyUiBlockState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Omit<ReplyUiBlockProps, "sendUiBlockReplyAnswer">;
  delivery?: "success" | "failure" | "pending";
  storedDraft?: string;
};

function state(
  name: string,
  code: string,
  options: Omit<Partial<ReplyUiBlockState>, "id" | "props"> & { props?: Partial<ReplyUiBlockState["props"]> } = {},
): ReplyUiBlockState {
  const id = `reply-ui-block-${name}`;
  return {
    ...options,
    id,
    width: options.width ?? 340,
    direction: options.direction ?? "ltr",
    props: {
      code, complete: true, reply: { sessionId: id, messageId: "msg_reply" }, directory: replyDirectory,
      ...options.props,
    },
  };
}

const button = (label: string) => `root = Stack([Button(${JSON.stringify(label)}, "primary", "plan")])`;

export const replyUiBlockColumns = [
  {
    key: "delivery",
    states: [
      state("ready", button("Confirm reply"), { delivery: "success" }),
      state("retry", button("Retry reply"), { delivery: "failure" }),
      state("pending", button("Send reply"), { delivery: "pending" }),
      state("invalid", invalidReplyCode),
      state("narrow", 'root = Stack([Text("Review the proposed changes before continuing with the next part of the task.")])', { width: 180 }),
      state("rtl", 'root = Stack([Text("راجع التغييرات المقترحة قبل متابعة الجزء التالي من المهمة.")])', {
        width: 240,
        direction: "rtl",
      }),
    ],
  },
  {
    key: "availability",
    states: [
      state("no-reply", button("Reply unavailable"), { props: { reply: null }, delivery: "success" }),
      state("no-directory", button("Directory unavailable"), { props: { directory: "" }, delivery: "success" }),
      state("streaming", button("Streaming reply"), { props: { complete: false }, delivery: "success" }),
      state("answered", button("Previous reply"), {
        delivery: "success",
        props: { answered: { picks: [{ button: "Previous reply", value: "plan" }], values: {}, skipped: [] } },
        storedDraft: JSON.stringify({ values: {}, chosen: [["plan", "Old draft"]], notes: [], note: "" }),
      }),
      state("restored", 'root = Stack([Input("note", "Review comment")])', {
        delivery: "success",
        storedDraft: JSON.stringify({ values: { note: restoredReplyValue }, chosen: [], notes: [], note: "" }),
      }),
      state("empty", "", { props: { complete: false } }),
    ],
  },
];

export const replyUiBlockStates = replyUiBlockColumns.flatMap(({ states }) => states);

export function seedReplyDrafts(storage: { setItem(key: string, value: string): void }, runtimeKey: string) {
  for (const { props, storedDraft } of replyUiBlockStates) {
    if (!storedDraft || !props.reply) continue;
    const { directory, reply, code } = props;
    const scope = [runtimeKey, directory, reply.sessionId, reply.messageId, uiBlockKey(code)];
    storage.setItem(`oc.ui-block.reply-draft.v1:${JSON.stringify(scope)}`, storedDraft);
  }
}
