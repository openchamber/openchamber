import React from 'react';
import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';

import { readableReplyText } from '@/components/chat/uiBlocks/replyBlocks';
import { isOpencodeNotFound, opencodeClient } from '@/lib/opencode/client';
import type { Part } from '@/lib/opencode/model';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useDirectorySync } from '@/sync/sync-context';
import type { State } from '@/sync/types';

const firstText = (parts: readonly Part[] | undefined, sessionID?: string, messageID?: string): string | null => {
  const text = (parts ?? []).find(
    (part): part is Extract<Part, { type: 'text' }> => part.type === 'text'
      && (!sessionID || part.sessionID === sessionID)
      && (!messageID || part.messageID === messageID),
  )?.text;
  return text?.trim() ? text : null;
};

const rowText = (text: string): string | null => {
  const plain = readableReplyText(text)
    .replace(/^\s*(`{3,}|~{3,})[^\n]*$/gm, '')
    .replace(/^\s*(>\s*)+/gm, '')
    .replace(/^\s*#{1,6}\s+/gm, '')
    .replace(/(\*\*|__|`)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return plain || null;
};

type MessageRead =
  | { status: 'loading' }
  | { status: 'ready'; text: string | null }
  | { status: 'missing' }
  | { status: 'failed' };

const useMessageReads = create<{ reads: Record<string, MessageRead> }>(() => ({ reads: {} }));

const readKey = (sessionId: string, messageId: string): string => `${getRuntimeKey()}\u0000${sessionId}\u0000${messageId}`;

const setRead = (key: string, read: MessageRead): void => {
  useMessageReads.setState((state) => ({ reads: { ...state.reads, [key]: read } }));
};

const forgetRead = (key: string): void => {
  useMessageReads.setState((state) => {
    const reads = { ...state.reads };
    delete reads[key];
    return { reads };
  });
};

const readMessage = (directory: string | null, sessionId: string, messageId: string, retryFailed: boolean): void => {
  const key = readKey(sessionId, messageId);
  const held = useMessageReads.getState().reads[key];
  if (held && !(retryFailed && held.status === 'failed')) return;
  const runtimeKey = getRuntimeKey();
  setRead(key, { status: 'loading' });
  void opencodeClient.getSessionMessage(sessionId, messageId, directory).then(
    (message): MessageRead => ({ status: 'ready', text: firstText(message.parts, sessionId, messageId) }),
    (error): MessageRead => ({ status: isOpencodeNotFound(error) ? 'missing' : 'failed' }),
  ).then((read) => {
    if (runtimeKey === getRuntimeKey()) setRead(key, read);
    else forgetRead(key);
  });
};

export const markPinnedMessageMissing = (sessionId: string, messageId: string): void => {
  setRead(readKey(sessionId, messageId), { status: 'missing' });
};

export type PinnedMessageLabel = {
  id: string;
  text: string | null;
  state: 'idle' | 'loading' | 'ready' | 'missing' | 'failed';
};

export const usePinnedMessageLabels = (
  sessionId: string | null,
  directory: string | null,
  ids: readonly string[],
  read: 'all' | 'last',
  retry = 0,
): PinnedMessageLabel[] => {
  const loaded = useDirectorySync(
    useShallow((state: State) => ids.map((id) => firstText(state.part[id], sessionId ?? undefined, id))),
    directory ?? undefined,
  );
  const reads = useMessageReads(useShallow((state) => ids.map((id) => (
    sessionId ? state.reads[readKey(sessionId, id)] : undefined
  ))));

  let lastHeld = -1;
  for (let index = ids.length - 1; index >= 0 && lastHeld < 0; index -= 1) {
    if (reads[index]?.status !== 'missing') lastHeld = index;
  }
  const wanted = ids.filter((_, index) => loaded[index] === null && (read === 'all' || index === lastHeld));
  const unread = wanted.filter((id) => !reads[ids.indexOf(id)]).join(' ');
  React.useEffect(() => {
    if (!sessionId || !unread) return;
    for (const id of unread.split(' ')) readMessage(directory, sessionId, id, false);
  }, [directory, sessionId, unread]);

  const wantedRef = React.useRef(wanted);
  wantedRef.current = wanted;
  React.useEffect(() => {
    if (!sessionId || retry === 0) return;
    for (const id of wantedRef.current) readMessage(directory, sessionId, id, true);
  }, [directory, retry, sessionId]);

  return React.useMemo(() => ids.map((id, index): PinnedMessageLabel => {
    const text = loaded[index];
    if (text !== null) return { id, text: rowText(text), state: 'ready' };
    const held = reads[index];
    if (!held) return { id, text: null, state: 'idle' };
    if (held.status === 'ready') return { id, text: held.text ? rowText(held.text) : null, state: 'ready' };
    return { id, text: null, state: held.status };
  }), [ids, loaded, reads]);
};
