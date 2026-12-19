import { effect, signal, untracked } from "nsh";
import type { Accessor } from "nsh";

import {
  stableReplyInputId,
  type UiBlockReplyAnswerData,
} from "@/components/chat/uiBlocks/answer";
import { opencodeClient } from "@/lib/opencode/client";
import { ascendingId } from "@/lib/opencode/ids";
import { UI_BLOCK_ANSWER_METADATA_KEY, uiBlockAnswerRecord } from "@/lib/uiBlockReply";
import { waitForPendingRevert } from "@/sync/session-actions";

import { getRuntimeKey } from "../state/runtime-switch";
import { sessionStorage } from "../state/storage";
import type { ContextRecord, LoadContexts } from "./message-contexts";
import { stagedReverts } from "./staged-reverts";

export type UiBlockReplyTarget = { sessionId: string; messageId: string; directory: string; block: string };

export type UiBlockAnswers = {
  /** The block's recorded answer; undefined until the session's answers are read. */
  answerOf: (target: UiBlockReplyTarget) => UiBlockReplyAnswerData | null | undefined;
  send: (target: UiBlockReplyTarget, answer: UiBlockReplyAnswerData, text: string) => Promise<void>;
};

const inputIds = new Map<string, string>();

const answerKey = (messageId: string, block: string) => `${messageId}\n${block}`;

const PAGE_LIMIT = 200;
const MAX_PAGES = 100;

export const loadSyntheticRecords: LoadContexts = async (sessionId, directory) => {
  const client = opencodeClient.getScopedSdkClient(directory);
  const records: ContextRecord[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  for (let pages = 0; pages < MAX_PAGES; pages += 1) {
    const page = await client.message.list(
      cursor ? { sessionID: sessionId, cursor } : { sessionID: sessionId, type: "synthetic", order: "desc", limit: PAGE_LIMIT },
    );
    for (const message of page.data) {
      if (message.type === "synthetic") records.push({ id: message.id, text: message.text, metadata: message.metadata });
    }
    const next = page.cursor.next;
    if (!next || seen.has(next) || page.data.length === 0) return records;
    seen.add(next);
    cursor = next;
  }
  throw new Error("UI block answers: synthetic history did not end");
};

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
  directory: Accessor<string | null>;
  busy: Accessor<boolean>;
  revert: Accessor<unknown>;
  load?: LoadContexts;
}): UiBlockAnswers {
  const wanted = signal(false);
  const loaded = signal<{ sessionId: string; answers: ReadonlyMap<string, UiBlockReplyAnswerData> } | null>(null);
  const sent = signal<ReadonlyMap<string, UiBlockReplyAnswerData>>(new Map());
  const load = input.load ?? loadSyntheticRecords;
  let ticket = 0;

  effect(() => {
    if (!wanted()) return;
    const sessionId = input.sessionId();
    input.busy();
    const mine = (ticket += 1);
    if (!sessionId) return;
    if (untracked(loaded)?.sessionId !== sessionId) loaded.set(null);
    void load(sessionId, untracked(input.directory))
      .then((records) => {
        if (mine === ticket) loaded.set({ sessionId, answers: answersIn(records) });
      })
      .catch((error: Error) => console.warn("[chat] failed to read the UI block answers:", error));
  });

  effect(() => {
    input.sessionId();
    sent.set(new Map());
  });

  return {
    answerOf(target) {
      if (!untracked(wanted)) void Promise.resolve().then(() => wanted.set(true));
      const key = answerKey(target.messageId, target.block);
      const done = sent().get(key);
      if (done) return done;
      const current = loaded();
      if (!current || current.sessionId !== target.sessionId) return undefined;
      return current.answers.get(key) ?? null;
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
