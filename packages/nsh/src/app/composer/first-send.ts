import type { Accessor, Signal } from "nsh";
import { untracked } from "nsh";
import { draftSessionMetadata } from "@/sync/draft-session-metadata";
import { Data } from "openchamber-native";
import { traitsOf } from "@/lib/locations/traits";
import { captureChatDirectoryCleanup } from "@/lib/chatDirectories";
import { opencodeClient } from "@/lib/opencode/client";
import { createChatDraftIdentity, type ChatDraftIdentity } from "@/lib/chatDraftPersistence";
import { noteDraftSendWaiting, waitForPendingDraftWorktreeRequest } from "@/lib/worktrees/pendingDraftWorktree";
import { useLinkedReferenceDrafts } from "@/components/chat/composer/linkedReferenceDrafts";
import type { InlineCommentDraftTarget } from "@/stores/useInlineCommentDraftStore";
import { openPendingSessionTranscript, waitForConnectionOrThrow } from "@/sync/session-actions";
import { descendingId } from "@/lib/opencode/ids";
import { useSessionDraftsStore } from "@/stores/useSessionDraftsStore";
import { useSessionUIStore, type NewSessionDraftState } from "@/sync/session-ui-store";
import { snapshot } from "../../state/bind";
import { captureRuntimeInstance, getRuntimeApiBaseUrl } from "../../state/runtime-switch";
import type { ComposerMessage } from "../../ui/composer/Composer";
import { useConfigStore } from "@/stores/useConfigStore";
import { deliverMessage } from "./deliver-message";
import { holdFirstSend, holdSessionCreation, keepCaretIn } from "./first-sends";
import { reopenDraft } from "./reopen-draft";
import { removeUnusedChatFolder, type PreparedChat } from "./prepared-chat";
import { currentModel, keepSelectionOfNewSession, pickedSelection } from "./send-parts";
import { promptFiles } from "./prompt-files";
import { reportSendFailure } from "./send-failure";
import { trackSend } from "./unconfirmed-sends";
import { takeArmedGoal } from "../goals/armed-goal";
import { explicitDraftPicks, pendingWorktreePicks, type ComposerChoices } from "./composer-choices";
import { prepareMentionAttachments } from "./mention-attachments";
import { moveComposerContext, takeComposerContext } from "./composer-context";
import { takePendingParts, holdPendingParts } from "./held-parts";
import { withDraftPermissionMode } from "./permission-control";
import type { createLiveDrafts } from "../../chat/live-drafts";
import type { ComposerTargets } from "./session-prompt";

const hasMessage = (message: ComposerMessage) => Boolean(message.text.trim()) || message.attachments.length > 0;

export type FirstSendHost = ComposerTargets & {
  drafts: ReturnType<typeof createLiveDrafts>;
  choices: ComposerChoices;
  key: Accessor<string>;
  sessionKey: (id: string, runtimeKey?: string) => string;
  draftSendKey: (draftId: number) => string;
  composerMode: Signal<"normal" | "shell">;
  targetDirectory: Accessor<string>;
  completedWorktree: Accessor<string | null>;
  draftDefaultsDirectory: Accessor<string | null>;
  defaultsHydration: Accessor<"pending" | "applied" | "failed">;
  defaultsCatalogReady: Accessor<boolean>;
  mounted: () => boolean;
  recordHistory: (runtimeKey: string, sessionId: string, directory: string, text: string, attachments: ComposerMessage["attachments"]) => void;
  followMoved: (draftId: number, identity: ChatDraftIdentity | null) => void;
  onSent: (result: { sessionId: string; started: boolean; directory: string }) => void;
};

export function createFirstSend(host: FirstSendHost) {
  const {
    drafts, choices, key, sessionKey, draftSendKey, composerMode, targetDirectory, completedWorktree, draftIdentity,
    draftDefaultsDirectory, defaultsHydration, defaultsCatalogReady,
  } = host;
  return (message: ComposerMessage): boolean => {
    const shellSend = untracked(composerMode) === "shell";
    const { agents } = snapshot(useConfigStore), shownModel = currentModel(), agentNames = agents.map((agent) => agent.name);
    const directory = targetDirectory();
    const sentDraft = snapshot(useSessionUIStore).newSessionDraft;
    const draftKey = key();
    const sendKey = draftSendKey(sentDraft.draftId);
    const pendingWorktree = sentDraft.pendingWorktreeRequestId ?? null;
    const completedDirectory = completedWorktree();
    const defaults = draftDefaultsDirectory() ? defaultsHydration() : "applied";
    const waits = (completedDirectory !== null && choices.worktreeCatalog(completedDirectory) === "waiting")
      || (sentDraft.target !== "chat" && defaults === "pending" && defaultsCatalogReady());
    const picks = pendingWorktree || waits ? null
      : defaults === "failed" ? explicitDraftPicks()
        : completedDirectory ? choices.worktreePicks(completedDirectory) : choices.picks(null);
    const unconfirmedIdentity = draftIdentity();
    const token = drafts.sent(draftKey, sendKey);
    if (token === null) return false;
    const unconfirmed = trackSend(unconfirmedIdentity, message);
    const draftTarget = untracked(host.inlineTarget);
    const sentReferenceTarget = untracked(host.referenceTarget);
    const context = shellSend ? takeComposerContext(null) : takeComposerContext(draftTarget, sentReferenceTarget, message.text);
    const sameRuntime = captureRuntimeInstance();
    const base = getRuntimeApiBaseUrl();
    const sentIdentity = untracked(draftIdentity);
    const pendingParts = shellSend ? [] : takePendingParts(null);
    const goal = shellSend ? null : takeArmedGoal(message.text, () => sameRuntime() && getRuntimeApiBaseUrl() === base);
    const stillOwnsDraft = () => {
      const current = useSessionUIStore.getState().newSessionDraft;
      return sameRuntime() && current.open && current.draftId === sentDraft.draftId;
    };
    const movePendingDraft = (destination: InlineCommentDraftTarget) => {
      moveComposerContext(draftTarget, destination, context.runtimeKey);
      useLinkedReferenceDrafts.getState().move(sentReferenceTarget, createChatDraftIdentity(context.runtimeKey, destination.directory, destination.sessionKey));
      const destinationKey = sessionKey(destination.sessionKey, context.runtimeKey);
      drafts.bind(destinationKey, createChatDraftIdentity(context.runtimeKey, destination.directory, destination.sessionKey));
      drafts.move(draftKey, destinationKey);
      host.followMoved(sentDraft.draftId, createChatDraftIdentity(context.runtimeKey, destination.directory, destination.sessionKey));
    };
    const openBeforeCreation = (id: string, resolved: string) => {
      Data.openNewSession(id, resolved);
      openPendingSessionTranscript(id, resolved);
      keepCaretIn(id);
      host.onSent({ sessionId: id, started: true, directory: resolved });
    };
    const worktreeDirectory = async (): Promise<string> => {
      if (!pendingWorktree) return directory;
      noteDraftSendWaiting(pendingWorktree, true);
      try {
        const created = await waitForPendingDraftWorktreeRequest(pendingWorktree);
        if (sameRuntime()) useSessionUIStore.getState().resolvePendingDraftWorktreeTarget(pendingWorktree, created);
        return created;
      } finally {
        noteDraftSendWaiting(pendingWorktree, false);
      }
    };
    let preparedChat: PreparedChat | null = null;
    let creating = false;
    let created: { id: string; directory: string } | null = null;
    let switched: { id: string; directory: string; draft: NewSessionDraftState; draftKey: string } | null = null;
    let creation: Promise<void> | null = null;
    let sending = { token, owner: sendKey };
    let releaseDraft = () => {};
    let releaseCreation = () => {};
    let releaseFirstSend = () => {};
    const worktree = worktreeDirectory();
    worktree.catch(() => undefined);
    const startDirectory = async (): Promise<string> => {
      const resolved = await worktree;
      if (!sameRuntime()) throw new Error();
      if (sentDraft.target !== "chat") return resolved;
      const cleanupChat = await captureChatDirectoryCleanup(context.runtimeKey);
      if (!stillOwnsDraft() || useSessionUIStore.getState().newSessionDraft.target !== "chat") throw new Error();
      const chatDirectory = await useSessionUIStore.getState().prepareChatDraftDirectory();
      const current = useSessionUIStore.getState().newSessionDraft;
      if (!stillOwnsDraft() || !chatDirectory || current.preparedChatDirectory !== chatDirectory) throw new Error();
      useSessionUIStore.setState({ newSessionDraft: { ...current, preparedChatDirectory: null } });
      preparedChat = { directory: chatDirectory, cleanup: cleanupChat };
      return chatDirectory;
    };
    void promptFiles(message.attachments, worktree, sameRuntime)
      .then(async (files) => {
        if (!shellSend) {
          const mentionDirectory = await worktree;
          const assertRuntime = () => {
            if (!sameRuntime() || getRuntimeApiBaseUrl() !== base) throw new Error("Runtime changed before sending");
          };
          files.push(...await prepareMentionAttachments(message, mentionDirectory, agentNames, assertRuntime));
        }
        return { files, resolved: await startDirectory() };
      })
      .then(async ({ files, resolved }) => {
        if (!sameRuntime()) throw new Error();
        const selection = picks ?? await pendingWorktreePicks(resolved, () => stillOwnsDraft() && targetDirectory() === resolved);
        if (!sameRuntime()) throw new Error();
        await waitForConnectionOrThrow();
        if (!sameRuntime()) throw new Error();
        const current = () => sameRuntime() && getRuntimeApiBaseUrl() === base;
        const assertRuntime = () => {
          if (!current()) throw new Error();
        };
        const metadata = withDraftPermissionMode(draftSessionMetadata(sentDraft), traitsOf(resolved).isolated, sentDraft.permissionMode);
        const id = descendingId("ses");
        unconfirmed?.progress.sessionMinted(id, sentDraft.target === "chat" ? resolved : null);
        const createdKey = sessionKey(id, context.runtimeKey);
        drafts.bind(createdKey, createChatDraftIdentity(context.runtimeKey, resolved, id));
        releaseDraft = () => drafts.settled(sendKey, token);
        sending = drafts.sentAlongside(createdKey);
        releaseFirstSend = holdFirstSend(id);
        releaseCreation = holdSessionCreation(id);
        if (stillOwnsDraft()) {
          switched = { id, directory: resolved, draft: useSessionUIStore.getState().newSessionDraft, draftKey: host.mounted() ? untracked(key) : draftKey };
          movePendingDraft({ directory: resolved, sessionKey: id });
          keepSelectionOfNewSession(id, selection);
          openBeforeCreation(id, resolved);
        }
        creating = true;
        creation = opencodeClient.createSession({ id, metadata, ...pickedSelection(selection) }, resolved)
          .then((answer) => {
            if (answer.id === id) return;
            void opencodeClient.deleteSession(answer.id, resolved).catch(() => undefined);
            throw new Error(`the server created the session as ${answer.id}, not ${id}`);
          })
          .catch((error: Error) => {
            console.error("[composer] session creation failed", error);
            throw new Error("Failed to create session");
          })
          .then(async () => {
            created = { id, directory: resolved };
            if (!sameRuntime()) throw new Error();
            if (sentDraft.workDraftId) void useSessionDraftsStore.getState().discard(sentDraft.workDraftId, { final: true }).catch(() => undefined);
            Data.registerSession(id, resolved);
            releaseDraft();
            releaseCreation();
            if (!shellSend) host.recordHistory(context.runtimeKey, id, resolved, message.text, message.attachments);
            assertRuntime();
            if (goal) await goal.save(id, resolved);
          });
        creation.catch(() => undefined);
        const onLeaving = () => {
          releaseFirstSend();
          return unconfirmed?.progress.requestLeaving();
        };
        if (shellSend) {
          await creation;
          await onLeaving();
          await opencodeClient.shellSession({ runtimeKey: context.runtimeKey, sessionId: id, directory: resolved, command: message.text });
          if (untracked(key) === createdKey) composerMode.set("normal");
        } else {
          await deliverMessage({ ready: creation, context, isCurrent: current, assertRuntime, sessionId: id, directory: resolved, text: message.text, files, picks: selection, createdIn: resolved, synthetic: [...pendingParts, ...(goal?.synthetic ?? []).map((text) => ({ text }))], confirmedMentions: message.confirmedMentions, agents, shownModel, unconfirmed, onLeaving });
          context.recordLinks(id, resolved, true);
        }
      })
      .catch(async (error: Error) => {
        await creation?.catch(() => undefined);
        const restoreParts = (to: InlineCommentDraftTarget | null) => {
          const identity = to ? createChatDraftIdentity(context.runtimeKey, to.directory, to.sessionKey) : sentIdentity;
          holdPendingParts(identity, pendingParts);
          goal?.restore(identity);
        };
        if (!created && preparedChat) removeUnusedChatFolder(preparedChat, creating, sameRuntime);
        if (created) {
          const createdTarget = { directory: created.directory, sessionKey: created.id };
          const createdKey = sessionKey(created.id, context.runtimeKey);
          const restored = drafts.failed(createdKey, message, null, sending.token, sending.owner);
          if (!restored) return;
          reportSendFailure(error, message.attachments.length > 0);
          context.restore(createdTarget, !hasMessage(restored));
          restoreParts(createdTarget);
          return;
        }
        const returnKey = switched?.draftKey ?? draftKey;
        if (switched) {
          const typedIn = { directory: switched.directory, sessionKey: switched.id };
          drafts.move(sessionKey(switched.id, context.runtimeKey), returnKey);
          host.followMoved(sentDraft.draftId, sentIdentity);
          if (draftTarget) moveComposerContext(typedIn, draftTarget, context.runtimeKey);
          useLinkedReferenceDrafts.getState().move(createChatDraftIdentity(context.runtimeKey, typedIn.directory, typedIn.sessionKey), sentReferenceTarget);
        }
        const restored = drafts.failed(returnKey, message, null, sending.token, sending.owner);
        if (!restored) return;
        reportSendFailure(error, message.attachments.length > 0);
        context.restore(null, !hasMessage(restored));
        restoreParts(null);
        if (switched && sameRuntime()) reopenDraft(switched.draft, switched.id, switched.directory);
      })
      .finally(() => {
        releaseFirstSend();
        releaseDraft();
        releaseCreation();
        drafts.settled(sending.owner, sending.token);
        unconfirmed?.settle();
      });
    return true;
  };
}
