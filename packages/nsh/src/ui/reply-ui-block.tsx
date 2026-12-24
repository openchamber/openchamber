import { computed } from "nsh";

import { uiBlockKey, uiBlockReplyDraft } from "@/components/chat/uiBlocks/answer";
import type { UiBlockReplyAnswerData, UiBlockReplyDraft } from "@/components/chat/uiBlocks/answer";
import { replyUiBlockProgram } from "@/components/chat/uiBlocks/taggedBlocks";

import { getRuntimeKey } from "../state/runtime-switch";
import { sessionStorage } from "../state/storage";
import { replyExtensionBlocks, replyExtensionPane } from "./reply-extension-blocks";
import { UiBlock } from "./ui-block";
import type { UiBlockHost } from "./ui-block";

const RECOVERED_BODY_LABEL = "oc-recovered-body-label";

type ReplyTarget = { sessionId: string; messageId: string; directory: string; block: string };

export type ReplyUiBlockProps = {
  code: string;
  block?: string;
  complete: boolean;
  reply: { sessionId: string; messageId: string } | null;
  directory: string;
  sessionId?: string;
  answered?: UiBlockReplyAnswerData | null;
  marginClass?: string;
  sendUiBlockReplyAnswer?: (target: ReplyTarget, answer: UiBlockReplyAnswerData, text: string) => Promise<void>;
};

function draftStorage(key: string) {
  return {
    load(): UiBlockReplyDraft | undefined {
      try {
        const raw = sessionStorage.getItem(key);
        return raw === null ? undefined : uiBlockReplyDraft.safeParse(JSON.parse(raw)).data;
      } catch {
        return undefined;
      }
    },
    save(draft: UiBlockReplyDraft | null) {
      if (draft) sessionStorage.setItem(key, JSON.stringify(draft));
      else sessionStorage.removeItem(key);
    },
  };
}

export function ReplyUiBlock(props: ReplyUiBlockProps) {
  const target = computed(() => {
    const { reply, directory, code } = props;
    if (!reply || !directory) return null;
    const { sessionId, messageId } = reply;
    return { sessionId, messageId, directory, block: props.block ?? uiBlockKey(code) };
  });
  const draftKey = computed(() => {
    const current = target();
    if (!current || !props.complete) return undefined;
    const { directory, sessionId, messageId } = current;
    const block = uiBlockKey(props.code);
    return `oc.ui-block.reply-draft.v1:${JSON.stringify([getRuntimeKey(), directory, sessionId, messageId, block])}`;
  });
  let shownKey = "";
  let shownBlock = 0;
  const shown = computed(() => {
    const key = draftKey() ?? "";
    if (key !== shownKey && shownKey !== "") shownBlock += 1;
    shownKey = key;
    return String(shownBlock);
  });
  const draft = computed(() => {
    const key = draftKey();
    return key === undefined ? undefined : draftStorage(key);
  });
  const host = computed((): UiBlockHost => {
    const current = target();
    const answered = current ? props.answered ?? null : null;
    const send = props.sendUiBlockReplyAnswer;
    return {
      kind: "reply",
      answered,
      submit: current && !answered && send
        ? (answer: UiBlockReplyAnswerData, text: string) => send(current, answer, text)
        : null,
    };
  });

  const extensions = replyExtensionBlocks(() => props.directory);
  const renderBlockPane = replyExtensionPane({
    get directory() { return props.directory; },
    get sessionId() { return props.reply?.sessionId ?? props.sessionId; },
  });

  return (
    <Each of={[shown()]}>
      {() => (
        <UiBlock
          source={replyUiBlockProgram(props.code, RECOVERED_BODY_LABEL)}
          complete={props.complete}
          host={host()}
          draft={draft()}
          marginClass={props.marginClass}
          extensionBlocks={extensions().blocks}
          unreadExtensions={extensions().unread}
          renderBlockPane={renderBlockPane}
        />
      )}
    </Each>
  );
}
