import type { GitQuickPushRecord } from '@maduoduo/ui/stores/useGitQuickPushStore';
import type { ChatMessageEntry } from './types';
import type { TimelineEntry } from './timelineEntries';

export type TimelineQuickPushRecordEntry = {
  kind: 'quick-push-record';
  key: string;
  record: GitQuickPushRecord;
  isLastInFlow?: boolean;
};

const messageEndTime = (message: ChatMessageEntry): number => {
  const time = message.info.time;
  if (time && typeof time === 'object') {
    if ('completed' in time && typeof time.completed === 'number' && time.completed > 0) return time.completed;
    if (typeof time.created === 'number' && time.created > 0) return time.created;
  }
  return 0;
};

export const timelineEntryEndTime = (entry: TimelineEntry): number => {
  if (entry.kind === 'quick-push-record') return entry.record.createdAt;
  if (entry.kind === 'turn') {
    if (typeof entry.turn.completedAt === 'number' && entry.turn.completedAt > 0) return entry.turn.completedAt;
    const lastAssistant = entry.turn.assistantMessages[entry.turn.assistantMessages.length - 1];
    if (lastAssistant) return messageEndTime(lastAssistant);
    return messageEndTime(entry.turn.userMessage);
  }
  return messageEndTime(entry.message);
};

export const mergeQuickPushRecordEntries = (
  entries: TimelineEntry[],
  records: readonly GitQuickPushRecord[],
): TimelineEntry[] => {
  if (records.length === 0) return entries;
  const quickPushEntries = records.map((record): TimelineQuickPushRecordEntry => ({
    kind: 'quick-push-record',
    key: `qpush:${record.id}`,
    record,
  }));
  if (entries.length === 0) return quickPushEntries;

  const output: TimelineEntry[] = [];
  let recordIndex = 0;
  entries.forEach((entry) => {
    while (
      recordIndex < quickPushEntries.length
      && quickPushEntries[recordIndex].record.createdAt <= timelineEntryEndTime(entry)
    ) {
      output.push(quickPushEntries[recordIndex]);
      recordIndex += 1;
    }
    output.push(entry);
  });
  while (recordIndex < quickPushEntries.length) {
    output.push(quickPushEntries[recordIndex]);
    recordIndex += 1;
  }
  return output;
};
