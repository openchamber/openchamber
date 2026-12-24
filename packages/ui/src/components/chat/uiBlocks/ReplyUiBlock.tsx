import React from 'react';
import type { Message } from '@/lib/opencode/model';
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { useSessionMessagesSelector } from '@/sync/sync-context';
import type { State } from '@/sync/types';
import { uiBlockKey, uiBlockReplyDraft, type UiBlockReplyDraft } from './answer';
import { sendUiBlockReplyAnswer, useUiBlockReplyAnswer } from './replyAnswer';
import { UiBlock, type UiBlockHost } from './UiBlock';

function loadDraft(key: string): UiBlockReplyDraft | undefined {
  try {
    const raw = sessionStorage.getItem(key);
    return raw === null ? undefined : uiBlockReplyDraft.safeParse(JSON.parse(raw)).data;
  } catch {
    return undefined;
  }
}

function saveDraft(key: string, draft: UiBlockReplyDraft | null) {
  try {
    if (draft) sessionStorage.setItem(key, JSON.stringify(draft));
    else sessionStorage.removeItem(key);
  } catch {
    return;
  }
}

const withoutLinePrefixes = (text: string) => text.replaceAll('\r', '').replace(/^[ \t>]+/gm, '').trimEnd();

export function ReplyUiBlock({ code, originalSource, complete, reply, directory }: {
  code: string;
  originalSource: string;
  complete: boolean;
  reply: { sessionId: string; messageId: string } | null;
  directory: string;
}) {
  const target = React.useMemo(() => (reply && directory
    ? { sessionId: reply.sessionId, messageId: reply.messageId, directory, block: uiBlockKey(originalSource) }
    : null), [reply, directory, originalSource]);
  const answered = useUiBlockReplyAnswer(target);
  const selectAddRoot = React.useCallback((messages: Message[], state: State): boolean | 'later' => {
    const message = messages.find((entry) => entry.id === target?.messageId);
    if (message?.role !== 'assistant') return true;
    const stopped = message.error !== undefined || message.finish === 'error' || message.finish === 'length';
    if (!stopped && message.time.completed !== undefined) return true;
    const tail = withoutLinePrefixes(originalSource);
    const endsHere = state.part[message.id]?.some((part) => part.type === 'text' && withoutLinePrefixes(part.text).endsWith(tail));
    if (!endsHere) return true;
    return stopped ? false : 'later';
  }, [target?.messageId, originalSource]);
  const addRoot = useSessionMessagesSelector(target?.sessionId ?? '', target?.directory, selectAddRoot);
  const runtimeKey = React.useSyncExternalStore(subscribeRuntimeEndpointChanged, getRuntimeKey, getRuntimeKey);
  const draftKey = target && complete
    ? `oc.ui-block.reply-draft.v1:${JSON.stringify([runtimeKey, target.directory, target.sessionId, target.messageId, target.block])}`
    : undefined;
  const draft = React.useMemo(() => draftKey ? {
    load: () => loadDraft(draftKey),
    save: (value: UiBlockReplyDraft | null) => saveDraft(draftKey, value),
  } : undefined, [draftKey]);
  const host = React.useMemo<UiBlockHost>(() => ({
    kind: 'reply',
    answered,
    submit: target && !answered ? (answer, text) => sendUiBlockReplyAnswer(target, answer, text) : null,
  }), [target, answered]);
  return <UiBlock key={draftKey} source={code} complete={complete} addRoot={addRoot} host={host} draft={draft} />;
}
