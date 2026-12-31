import type { Message, Part } from "@/lib/opencode/model"
import { readPromptOrigin } from "@/lib/opencode/prompt-origin"
import type { State } from './types';
import { messagesBefore } from './message-ordering';
import { resolveSessionRevertMessageID } from './session-revert-resolver';
import { historyWithPages, type InputHistoryPage } from '@/lib/messages/sharedPageHistory';

type HistoryContext = Extract<Message, { role: 'synthetic' }>;
const NO_CONTEXT: HistoryContext[] = [];

function contextBefore(messages: readonly Message[], index: number) {
  if (index <= 0 || messages[index - 1].role !== 'synthetic') return NO_CONTEXT;
  const context: HistoryContext[] = [];
  for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
    const candidate = messages[cursor];
    if (candidate.role !== 'synthetic') break;
    context.push(candidate);
  }
  return context.reverse();
}

export function contextCarriersForMessage(messages: readonly Message[], messageID: string) {
  return contextBefore(messages, messages.findIndex((message) => message.id === messageID));
}

type UserMessageHistoryRecord = {
  message: Message;
  parts: Part[];
  context: HistoryContext[];
};

export type TranscriptPrompt = {
  text: string;
  pages?: InputHistoryPage[];
  createdAt: number;
};

export type UserMessageHistorySnapshot = {
  sessionID: string;
  revertMessageID?: string;
  records: UserMessageHistoryRecord[];
  history: TranscriptPrompt[];
  commands: TranscriptPrompt[];
};

const EMPTY_PARTS: Part[] = [];
const EMPTY_RECORDS: UserMessageHistoryRecord[] = [];
const EMPTY_HISTORY: TranscriptPrompt[] = [];

export const EMPTY_USER_MESSAGE_HISTORY_SNAPSHOT: UserMessageHistorySnapshot = {
  sessionID: '',
  revertMessageID: undefined,
  records: EMPTY_RECORDS,
  history: EMPTY_HISTORY,
  commands: EMPTY_HISTORY,
};

const getFirstTextFromParts = (parts: Part[]): string => {
  for (const part of parts) {
    if (part.type === 'text' && part.text.length > 0) return part.text;
  }
  return '';
};

const areRecordsEqual = (left: UserMessageHistoryRecord[], right: UserMessageHistoryRecord[]): boolean => {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    if (left[index]?.message !== right[index]?.message || left[index]?.parts !== right[index]?.parts) {
      return false;
    }
    const context = left[index].context;
    const next = right[index].context;
    if (context.length !== next.length || context.some((item, i) => item !== next[i])) return false;
  }
  return true;
};

const arePromptsEqual = (left: readonly TranscriptPrompt[], right: readonly TranscriptPrompt[]): boolean => {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    if (left[index]?.text !== right[index]?.text || left[index]?.createdAt !== right[index]?.createdAt) {
      return false;
    }
  }
  return true;
};

const buildPromptHistory = (records: readonly UserMessageHistoryRecord[]): TranscriptPrompt[] => {
  if (records.length === 0) return EMPTY_HISTORY;
  const history: TranscriptPrompt[] = [];
  for (const record of records) {
    if (readPromptOrigin(record.message)) continue;
    const text = getFirstTextFromParts(record.parts);
    if (text.length > 0) {
      history.push({ ...historyWithPages(text, record.context), createdAt: record.message.time.created });
    }
  }
  return history;
};

export const buildUserMessageHistorySnapshot = (
  state: Pick<State, 'session' | 'message' | 'part'>,
  sessionID: string,
  previous: UserMessageHistorySnapshot = EMPTY_USER_MESSAGE_HISTORY_SNAPSHOT,
): UserMessageHistorySnapshot => {
  if (!sessionID) {
    return EMPTY_USER_MESSAGE_HISTORY_SNAPSHOT;
  }

  const messages = state.message[sessionID] ?? [];
  const revertMessageID = resolveSessionRevertMessageID(state.session, sessionID);
  const records: UserMessageHistoryRecord[] = [];
  const commands: TranscriptPrompt[] = [];
  const visible = messagesBefore(messages, revertMessageID);
  for (const [index, message] of visible.entries()) {
    if (message.role === 'shell') {
      if (message.command.length > 0) commands.push({ text: message.command, createdAt: message.time.created });
      continue;
    }
    if (message.role !== 'user') {
      continue;
    }
    records.push({
      message,
      context: contextBefore(visible, index),
      parts: state.part[message.id] ?? EMPTY_PARTS,
    });
  }

  const sameSession = previous.sessionID === sessionID;
  const recordsUnchanged = sameSession && areRecordsEqual(previous.records, records);
  const commandsUnchanged = sameSession && arePromptsEqual(previous.commands, commands);

  if (recordsUnchanged && commandsUnchanged && previous.revertMessageID === revertMessageID) {
    return previous;
  }

  return {
    sessionID,
    revertMessageID,
    records: recordsUnchanged ? previous.records : records.length > 0 ? records : EMPTY_RECORDS,
    history: recordsUnchanged ? previous.history : buildPromptHistory(records),
    commands: commandsUnchanged ? previous.commands : commands.length > 0 ? commands : EMPTY_HISTORY,
  };
};
