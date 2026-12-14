import "../../../../../../src/host/install";

import { Text, View, mount, signal } from "nsh";

import { useConnectionRecoveryStore } from "@/components/connection/connectionRecovery";
import { getChatDraftIdentityKey, type ChatDraftIdentity } from "@/lib/chatDraftPersistence";
import type { MessageQueueTarget, QueuedMessage } from "@/stores/messageQueueStore";
import { buildComposerContext, expandCommentSnippets } from "@/components/chat/composer/submit/buildOutgoingMessage";
import { CONTEXT_METADATA_KEY, draftFromContextPayload } from "@/lib/messages/contextParts";
import type { ComposerSendHandlers } from "@/components/chat/composer/input/composerSendHandlers";
import { useComposerQueueActions } from "../../../../../../src/ported/components/chat/composer/input/useComposerQueueActions";
import { useHook } from "../../../../../../src/state/hooks/use-hook";

// packages/ui's useComposerQueueActions.test.tsx, hosted by useHook instead of react-dom:
// one shared composer serves every session, as ChatInput does across a session switch.
type Session = { identity: ChatDraftIdentity; target: MessageQueueTarget; text: string };
const sessionA: Session = {
  identity: { runtimeKey: "runtime", directory: "/repo", sessionId: "ses_a" },
  target: { runtimeKey: "runtime", directory: "/repo", sessionId: "ses_a" },
  text: "question in A",
};
const sessionB: Session = {
  identity: { runtimeKey: "runtime", directory: "/repo", sessionId: "ses_b" },
  target: { runtimeKey: "runtime", directory: "/repo", sessionId: "ses_b" },
  text: "unsent draft in B",
};

const session = signal(sessionA);
const queued = signal<string[]>([]);
const waits = signal(0);
const finished = signal(0);
const composerMessage = signal("");
let takenForEdit: QueuedMessage | null = null;
let releaseFileReads: () => void = () => {};
let fileReadsPending = false;

const settle = (work: Promise<unknown>) => {
  void work.finally(() => finished.update((count) => count + 1));
};

const sendHandlers: ComposerSendHandlers = {
  handleSubmitRef: { current: async () => {} },
  handleQueueMessageRef: { current: async () => {} },
};

// Waits like the composer does while picked files are still being read.
const waitForPendingAttachments = async (): Promise<boolean> => {
  waits.update((count) => count + 1);
  if (!fileReadsPending) return false;
  await new Promise<void>((resolve) => {
    releaseFileReads = resolve;
  });
  fileReadsPending = false;
  return true;
};

let actions: ReturnType<typeof useComposerQueueActions> | null = null;
// The draft the composer shows, as useComposerDraftText keeps it.
const shownDraft: { current: ChatDraftIdentity | null } = { current: null };

function Probe() {
  const ready = useHook(() => {
    const shown = session();
    shownDraft.current = shown.identity;
    const next = useComposerQueueActions({
      inlineContext: {
        isMobileCommentOpen: () => false, hasDrafts: false, attachmentsToSend: () => [],
        inlineDraftTarget: null, consumeDrafts: () => [],
      },
      attachmentWork: { waitForPendingAttachments },
      largePasteState: { largeTextPasteOffer: null },
      i18n: { t: (key) => key },
      draftText: { setMessage: (value: string) => composerMessage.set(value), currentChatDraftIdentityRef: shownDraft },
      // The composer's draft history: a restore or clear of the shown draft shows in its text.
      draftHistory: {
        restoreDraft: (target, text) => {
          if (target && shownDraft.current && getChatDraftIdentityKey(target) === getChatDraftIdentityKey(shownDraft.current)) composerMessage.set(text);
        },
        clearDraft: (target) => {
          if (target && shownDraft.current && getChatDraftIdentityKey(target) === getChatDraftIdentityKey(shownDraft.current)) composerMessage.set("");
        },
      },
      editorState: { composerRef: { current: null } },
      sendHandlers,
      sendAvailability: { getCurrentInputSnapshot: () => ({ message: shown.text, hasContent: true }) },
      sessionScope: {
        currentSessionId: shown.identity.sessionId, inputMode: "normal",
        sendHeldByMissingFolderRef: { current: () => false }, consumePendingSyntheticParts: () => null,
        projectActionsRef: { current: null }, clearAttachedFiles: () => {}, chatDraftIdentity: shown.identity,
      },
      queueState: {
        messageQueueTarget: shown.target, queueActionScope: { current: null },
        addToQueue: async (target, message) => {
          queued.update((list) => [...list, `${target.sessionId}:${message.content}`]);
        },
        popQueuedToInput: async () => takenForEdit,
      },
      language: {
        guestCommands: [], readSessionMentionsBeforeSend: async () => true, linkedReferences: [],
        availableSkills: [], referenceLinksIn: () => [], sessionMentionsIn: () => [], rememberSessionMentions: () => {},
      },
      selection: { currentProviderId: "", currentModelId: "", mailboxTarget: null, currentAgentName: undefined, currentVariant: undefined },
      mentionAttachments: {
        sanitizeAttachmentsForSend: (attachments) => [...(attachments ?? [])],
        prepareReadOnSendMentions: async () => ({ status: "ready", prepared: new Map() }),
        mentionableAgents: () => [],
        extractInlineFileMentions: (text) => ({ sanitizedText: text, attachments: [] }),
      },
      referenceDrafts: { setLinkedReferencesFor: () => {}, updateLinkedReferencesFor: () => {}, updateLinkedReferences: () => {} },
      preferences: { isMobile: false },
      // The hook's packages/ui functions whose modules reach the sync layer: the message building is
      // packages/ui's own, the session and queue calls are not reached by these cases.
      live: {
        prepareUserMessageResume: () => async () => {},
        withRegisteredSharedPages: async (references) => references,
        recordLinkedReferences: () => {},
        isSessionModelChosen: () => false,
        messages: { CONTEXT_METADATA_KEY, draftFromContextPayload, buildComposerContext, expandCommentSnippets },
        messageQueue: { capturePendingQueueItem: () => undefined, getQueueForTarget: () => [] },
      },
    });
    actions = next;
    sendHandlers.handleQueueMessageRef.current = (startedInDraft) => {
      const work = next.handleQueueMessage(startedInDraft);
      settle(work);
      return work;
    };
    return shown.identity.sessionId;
  });
  return <Text testID="session">{ready()}</Text>;
}

function Button(props: { id: string; onPress: () => void }) {
  return (
    <View testID={props.id} role="button" accessibilityLabel={props.id} onPress={props.onPress}>
      <Text>{props.id}</Text>
    </View>
  );
}

// The message text shows line breaks as \n, so its accessibility name keeps them.
const edit = (content: string) => {
  takenForEdit = { id: "msg_1", content, text: content, createdAt: 0 };
  actions?.handleQueuedMessageEdit("msg_1");
};

mount(() => (
  <View>
    <Probe />
    <Text testID="queued">{queued().join("|") || "none"}</Text>
    <Text testID="waits">{String(waits())}</Text>
    <Text testID="finished">{String(finished())}</Text>
    <Text testID="message">{composerMessage().replace(/\n/g, "\\n") || "empty"}</Text>
    <Button id="queue" onPress={() => { if (actions) settle(actions.handleQueueMessage()); }} />
    <Button id="outage-on" onPress={() => useConnectionRecoveryStore.setState({ actionsUnavailable: true })} />
    <Button id="outage-off" onPress={() => useConnectionRecoveryStore.setState({ actionsUnavailable: false })} />
    <Button id="files-pending" onPress={() => { fileReadsPending = true; }} />
    <Button id="files-read" onPress={() => releaseFileReads()} />
    <Button id="open-b" onPress={() => session.set(sessionB)} />
    <Button id="blank-a" onPress={() => session.set({ ...sessionA, text: "  \n" })} />
    <Button id="edit" onPress={() => edit("queued follow-up")} />
  </View>
));
