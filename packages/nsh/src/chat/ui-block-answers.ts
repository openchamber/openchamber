import { effect, signal, untracked } from "nsh";
import type { Accessor } from "nsh";

import {
  stableReplyInputId,
  type UiBlockReplyAnswerData,
} from "@/components/chat/uiBlocks/answer";
import { opencodeClient } from "@/lib/opencode/client";
import { ascendingId } from "@/lib/opencode/ids";
import type { Message } from "@/lib/opencode/model";
import { UI_BLOCK_ANSWER_METADATA_KEY, uiBlockAnswerRecord } from "@/lib/uiBlockReply";
import { waitForPendingRevert } from "@/sync/session-actions";

import { memo } from "../state/bind";
import { getRuntimeKey } from "../state/runtime-switch";
import { sessionStorage } from "../state/storage";
import { contextRecords, type ContextRecord } from "./message-contexts";
import { stagedReverts } from "./staged-reverts";

export type UiBlockReplyTarget = { sessionId: string; messageId: string; directory: string; block: string };

export type UiBlockAnswers = {
  /** The block's recorded answer; undefined until the session's history is read. */
  answerOf: (target: UiBlockReplyTarget) => UiBlockReplyAnswerData | null | undefined;
  send: (target: UiBlockReplyTarget, answer: UiBlockReplyAnswerData, text: string) => Promise<void>;
};

const inputIds = new Map<string, string>();

const answerKey = (messageId: string, block: string) => `${messageId}\n${block}`;

function answersIn(records: readonly ContextRecord[]): ReadonlyMap<string, UiBlockReplyAnswerData> {
  const found = new Map<string, UiBlockReplyAnswerData>();
  for (const record of [...records].sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0))) {
    const parsed = uiBlockAnswerRecord.safeParse(record.metadata?.[UI_BLOCK_ANSWER_METADATA_KEY]);
    if (!parsed.success) continue;
    const key = answerKey(parsed.data.messageId, parsed.data.block);
    if (!found.has(key)) found.set(key, parsed.data.answer);
  }
  return found;
}

export function createUiBlockAnswers(input: {
  sessionId: Accessor<string | null>;
  revert: Accessor<unknown>;
  notices: Accessor<readonly Message[]>;
  historyRead: Accessor<boolean>;
}): UiBlockAnswers {
  const sent = signal<ReadonlyMap<string, UiBlockReplyAnswerData>>(new Map());
  const recorded = memo(() => answersIn(contextRecords(input.notices())));

  effect(() => {
    input.sessionId();
    sent.set(new Map());
  });

  return {
    answerOf(target) {
      const key = answerKey(target.messageId, target.block);
      const answer = sent().get(key) ?? recorded().get(key);
      return answer ?? (input.historyRead() && input.sessionId() === target.sessionId ? null : undefined);
    },
    async send(target, answer, text) {
      const runtimeKey = getRuntimeKey();
      await waitForPendingRevert(target.sessionId, target.directory);
      const shown = untracked(input.sessionId) === target.sessionId;
      if (shown ? untracked(input.revert) : untracked(stagedReverts).has(target.sessionId)) await opencodeClient.commitRevert(target.sessionId, target.directory);
      await opencodeClient.resumeWithSyntheticInput({
        runtimeKey,
        id: stableReplyInputId(
          JSON.stringify([runtimeKey, target.directory, target.sessionId, target.messageId, target.block]),
          sessionStorage,
          inputIds,
          () => ascendingId("msg"),
        ),
        sessionId: target.sessionId,
        directory: target.directory,
        text,
        metadata: { [UI_BLOCK_ANSWER_METADATA_KEY]: { messageId: target.messageId, block: target.block, answer } },
      });
      if (untracked(input.sessionId) === target.sessionId) {
        sent.set(new Map(untracked(sent)).set(answerKey(target.messageId, target.block), answer));
      }
    },
  };
}
