import type { MessageHistoryValue } from './composer/state/useMessageHistory';
import type { InputHistoryScope } from '@/lib/inputHistoryScope';
import type { QueuedContextPart } from '@/stores/messageQueueItem';
import type { ComposerReference } from './composer/composerReferences';
import { referenceTextLink } from './composer/referenceLinks';
import {
  createInputHistorySubmission,
  queuedHistorySubmission,
  type InputHistoryAttachment,
  type InputHistoryEntry,
  type InputHistoryIdentity,
  type InputHistorySubmission,
} from '@/stores/useInputHistoryStore';
import type { AttachedFile } from '@/stores/types/sessionTypes';
import type { TranscriptPrompt } from '@/sync/user-message-history';
import { toServerFileUrl } from './composer/attachments/filePaths';

type HistoryQueuedMessage = {
  content: string;
  context?: readonly QueuedContextPart[];
  attachments?: readonly AttachedFile[];
};

type BuildHistorySubmissionsArgs = {
  inputMode: 'normal' | 'shell';
  queuedMessages: readonly HistoryQueuedMessage[];
  composerText: string;
  references?: readonly ComposerReference[];
  composerAttachments: readonly AttachedFile[];
  includeComposer: boolean;
};

type BuildComposerHistoryValuesArgs = {
  inputMode: 'normal' | 'shell';
  scope: InputHistoryScope;
  prompts: readonly TranscriptPrompt[];
  commands: readonly TranscriptPrompt[];
  entries: readonly InputHistoryEntry[];
};

export function buildChatInputHistorySubmissions({
  inputMode,
  queuedMessages,
  composerText,
  references,
  composerAttachments,
  includeComposer,
}: BuildHistorySubmissionsArgs): InputHistorySubmission[] | undefined {
  if (inputMode === 'shell') return undefined;

  const submissions = queuedMessages.map((queued) => (
    queuedHistorySubmission(queued.content, queued.attachments ?? [], queued.context)
  ));

  if (includeComposer) {
    const pages = [];
    for (const reference of references ?? []) {
      if (reference.kind !== 'shared-page' || !reference.receivedId) continue;
      const { receivedId, host, title } = reference;
      composerText = composerText.replaceAll(referenceTextLink(reference), () => referenceTextLink({ ...reference, link: undefined }));
      pages.push({ receivedId, host, title });
    }
    submissions.push(createInputHistorySubmission(composerText, composerAttachments, pages));
  }

  return submissions.length > 0 ? submissions : undefined;
}

export function buildComposerHistoryValues({
  inputMode,
  scope,
  prompts,
  commands,
  entries,
}: BuildComposerHistoryValuesArgs): Array<MessageHistoryValue<AttachedFile>> {
  if (inputMode === 'shell') return commands.map((command) => ({ text: command.text, attachments: [] }));
  const values = scope === 'session'
    ? mergeSessionInputHistory(prompts, entries)
    : mapInputHistoryEntriesToValues(entries);
  return values.filter((value) => value.attachments.length > 0 || value.text.trim().length > 0);
}

function materializeHistoryAttachment(attachment: InputHistoryAttachment): AttachedFile | null {
  if (attachment.source === 'file-url') {
    if (!attachment.reference || (attachment.reference.startsWith('data:') && !attachment.path)) return null;
    return {
      id: `history-${attachment.key}`,
      file: new File([], attachment.filename, { type: attachment.mimeType }),
      dataUrl: attachment.reference,
      mimeType: attachment.mimeType,
      filename: attachment.filename,
      size: attachment.size,
      source: 'local',
      serverPath: attachment.path ?? attachment.reference,
      agentPath: attachment.path,
    };
  }

  if (attachment.source === 'vscode-file') {
    return {
      id: `history-${attachment.key}`,
      file: new File([], attachment.filename, { type: attachment.mimeType }),
      dataUrl: toServerFileUrl(attachment.reference),
      mimeType: attachment.mimeType,
      filename: attachment.filename,
      size: attachment.size,
      source: 'vscode',
      vscodePath: attachment.reference,
      vscodeSource: 'file',
    };
  }

  return null;
}

export function mapInputHistoryEntriesToValues(
  entries: readonly InputHistoryEntry[],
): Array<MessageHistoryValue<AttachedFile>> {
  return entries.map((entry) => ({
    text: entry.text,
    pages: entry.pages,
    attachments: entry.restorableAttachments
      .map(materializeHistoryAttachment)
      .filter((attachment): attachment is AttachedFile => attachment !== null),
  }));
}

export function mergeSessionInputHistory(
  transcript: readonly TranscriptPrompt[],
  entries: readonly InputHistoryEntry[],
): Array<MessageHistoryValue<AttachedFile>> {
  const persistedTexts = new Set(entries.map((entry) => entry.text));
  const timed: Array<{ at: number; value: MessageHistoryValue<AttachedFile> }> = [
    ...transcript
      .filter((prompt) => !persistedTexts.has(prompt.text))
      .map((prompt) => ({ at: prompt.createdAt, value: { text: prompt.text, attachments: [], pages: prompt.pages } })),
    ...mapInputHistoryEntriesToValues(entries)
      .map((value, index) => ({ at: Math.floor(entries[index]!.submittedAt / 1000), value })),
  ];
  return timed.sort((left, right) => left.at - right.at).map((item) => item.value);
}

export function buildInputHistoryNavigatorIdentity(
  scope: InputHistoryScope,
  identity: InputHistoryIdentity | null,
): string {
  if (!identity) return `${scope}\nmissing`;
  return [scope, identity.runtimeKey, identity.directory, identity.sessionId].join('\n');
}
