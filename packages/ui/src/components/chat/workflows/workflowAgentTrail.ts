import React from 'react';

import { describeTool, toolCallText } from '@/components/chat/work-status/subagentActivity';
import { readableReplyText } from '@/components/chat/uiBlocks/replyBlocks';
import type { Message, Part } from '@/lib/opencode/model';
import { useDirectorySync } from '@/sync/sync-context';
import type { State } from '@/sync/types';

const STEP_LOOKBACK = 6;
const TEXT_EXCERPT = 400;

type AgentTrailCall = { text: string; running: boolean };
type AgentTrail = { calls: AgentTrailCall[]; text: string | null };

const EMPTY: AgentTrail = { calls: [], text: null };

const readTrail = (messages: readonly Message[] | undefined, parts: State['part'], limit: number, withText: boolean): AgentTrail => {
  if (!messages || messages.length === 0) return EMPTY;
  const calls: AgentTrailCall[] = [];
  let text: string | null = null;
  let steps = 0;
  for (let index = messages.length - 1; index >= 0 && steps < STEP_LOOKBACK && (calls.length < limit || (withText && text === null)); index -= 1) {
    const message = messages[index];
    if (message.role !== 'assistant') continue;
    steps += 1;
    const messageParts: readonly Part[] = parts[message.id] ?? [];
    for (let partIndex = messageParts.length - 1; partIndex >= 0; partIndex -= 1) {
      const part = messageParts[partIndex];
      if (part.type === 'tool' && calls.length < limit) {
        calls.push({ text: toolCallText(describeTool(part)), running: part.state.status === 'running' || part.state.status === 'pending' });
      } else if (withText && text === null && part.type === 'text' && part.text.trim()) {
        const trimmed = readableReplyText(part.text).trim();
        if (trimmed) text = trimmed.length > TEXT_EXCERPT ? `…${trimmed.slice(-TEXT_EXCERPT)}` : trimmed;
      }
    }
  }
  return { calls: calls.reverse(), text };
};

type Inputs = { messages: Message[] | undefined; latest: Part[] | undefined; encoded: string };

export const useWorkflowAgentTrail = (sessionId: string | undefined, directory: string, limit: number, withText: boolean): AgentTrail => {
  const last = React.useRef<Inputs | null>(null);
  const encoded = useDirectorySync(
    React.useCallback((state: State) => {
      if (!sessionId) return '';
      const messages = state.message[sessionId];
      const newest = messages?.at(-1);
      const latest = newest ? state.part[newest.id] : undefined;
      const previous = last.current;
      if (previous && previous.messages === messages && previous.latest === latest) return previous.encoded;
      const trail = readTrail(messages, state.part, limit, withText);
      const next = trail.calls.length === 0 && trail.text === null ? '' : JSON.stringify(trail);
      last.current = { messages, latest, encoded: next };
      return next;
    }, [limit, sessionId, withText]),
    directory,
  );
  return React.useMemo((): AgentTrail => (encoded ? JSON.parse(encoded) : EMPTY), [encoded]);
};
