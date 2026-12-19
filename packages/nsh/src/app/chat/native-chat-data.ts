import { Data, Workspace } from "openchamber-native";

import { createChatDraftIdentity } from "@/lib/chatDraftPersistence";
import { fileTreeChanges } from "@/lib/fileTreeChanges";
import { fetchGoalObjectiveContent, writeGoalObjectiveFile } from "@/lib/goalObjectiveFiles";
import { composeForkSessionMessage } from "@/lib/messages/executionMeta";
import { flattenAssistantTextParts } from "@/lib/messages/messageText";
import { traitsOf } from "@/lib/locations/traits";
import { isOpencodeNotFound, opencodeClient } from "@/lib/opencode/client";
import { isLocationNotFoundError } from "@/lib/opencode/location-errors";
import { findMessagePageItem } from "@/lib/opencode/messagePaging";
import type { FilePart, Message, Part, Session } from "@/lib/opencode/model";
import { applyForkInheritance } from "@/lib/sessionForkInheritance";
import { getSessionGoal } from "@/lib/sessionGoalMetadata";
import { sessionEvents } from "@/lib/sessionEvents";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useInputStore } from "@/sync/input-store";
import { revertLeftFilesUnchanged } from "@/sync/revert-outcome";
import { descendantRevertCutoff, revertTurns, stageRevertRemovingFolders } from "@/sync/revert-stage";
import { resolveGoalObjective, useSessionUIStore } from "@/sync/session-ui-store";
import type { WorktreeMetadata } from "@/types/worktree";
import { readForkMessages } from "@/sync/session-metadata-helpers";
import { forkAtTranscriptCut, transcriptCutAfterMessage, transcriptCutForMessage } from "@/sync/transcript-cut";

import { loadContextRecords } from "../../chat/message-contexts";
import { sessions as listed, status, transcript as live } from "../../sources/desktop-data";
import { liveSource } from "../../sources/live-source";
import { contextCarriersForMessage, patchSessionMetadata, reconcileExternallyDeletedSession, restoreContextPartsToInput, runRevertOperation, setContextObligatoryMessage } from "../../state/native-session-actions";
import { readSessionDescendants } from "../../state/read-session-descendants";
import { captureRuntimeInstance, getRuntimeApiBaseUrl, getRuntimeKey } from "../../state/runtime-switch";
import { dataUrlOf } from "../../ui/composer/attachments";
import { defaultGoalBudget, sessionGoalIntro, setSessionGoal } from "../goals/goal-actions";
import type { ChatData, ListedSession } from "./chat-data";
import { answerForkProject } from "./chat-data";
import { persistedTranscript } from "./persisted-transcript";

const byDirectory = await Workspace.sessions();

function captureChatRuntime() {
  const base = getRuntimeApiBaseUrl();
  const isCurrent = captureRuntimeInstance();
  return () => isCurrent() && getRuntimeApiBaseUrl() === base;
}

async function promptDraftFromParts(parts: Part[]) {
  return {
    text: parts.flatMap((part) => part.type === "text" ? [part.text] : []).join("\n").trim(),
    files: await Promise.all(parts.filter((part): part is FilePart => part.type === "file" && Boolean(part.url)).map(async (part) => ({
      url: part.inlineImage ? dataUrlOf(part.mime, new Uint8Array(await part.inlineImage.arrayBuffer())) : part.url,
      mimeType: part.mime,
      filename: part.filename ?? "attachment",
    }))),
  };
}

async function historySince(sessionId: string, directory: string, stop: (message: Message) => boolean, isCurrent: () => boolean) {
  const messages: Message[] = [];
  await findMessagePageItem(sessionId, ({ info }) => {
    if (stop(info)) return true;
    messages.push(info);
    return false;
  }, { order: "desc", requireComplete: true, isCurrent }, directory);
  return messages.reverse();
}

function refreshRevertedFiles(directory: string) {
  sessionEvents.requestGitRefresh({ directory });
  fileTreeChanges.unknownChange(directory);
}

export const revertToPrompt = (sessionId: string, messageId: string, directory: string, working: boolean, isCurrent: () => boolean): Promise<{ filesUnchanged: boolean; text: string }> => {
  const currentRuntime = captureChatRuntime();
  const runtimeKey = getRuntimeKey();
  const assertRuntime = () => {
    if (!currentRuntime()) throw new Error("Runtime changed while reverting");
  };
  return runRevertOperation(sessionId, async () => {
    if (!isCurrent()) throw new Error("Source session changed before reverting");
    const { info, parts } = await opencodeClient.getSessionMessage(sessionId, messageId, directory);
    if (info.role !== "user") throw new Error("Revert target is not a prompt");
    const draft = await promptDraftFromParts(parts);
    const target = createChatDraftIdentity(runtimeKey, directory, sessionId);
    if (!target) throw new Error("Revert target has no composer directory");
    const descendants = await readSessionDescendants(sessionId, directory, assertRuntime);
    const active = await opencodeClient.getActiveSessionStatuses(directory);
    assertRuntime();
    if (!isCurrent()) throw new Error("Source session changed before reverting");
    if (working || active?.[sessionId]) {
      await opencodeClient.abortSession(sessionId, directory).catch(() => undefined);
    }
    let found = false;
    const messages = await historySince(sessionId, directory, (message) => {
      if (found) return message.role !== "synthetic";
      found = message.id === messageId;
      return false;
    }, currentRuntime);
    if (!found) throw new Error("Revert target left the transcript");
    const cutoff = descendantRevertCutoff({ session: descendants }, info);
    for (const child of descendants) {
      const childDirectory = child.directory || directory;
      try {
        assertRuntime();
        if (active?.[child.id]) await opencodeClient.abortSession(child.id, childDirectory).catch(() => undefined);
        const childMessages = await historySince(child.id, childDirectory, () => false, currentRuntime);
        const childTarget = childMessages.find((message) => message.role === "user" && message.time.created >= cutoff);
        if (!childTarget) continue;
        assertRuntime();
        await stageRevertRemovingFolders(child.id, transcriptCutForMessage(childMessages, childTarget.id),
          revertTurns(childMessages, childTarget.time.created), childDirectory, assertRuntime);
        refreshRevertedFiles(childDirectory);
      } catch (error) {
        assertRuntime();
        console.warn("[revert] Could not revert a descendant session:", error);
      }
    }
    assertRuntime();
    const staged = await stageRevertRemovingFolders(sessionId, transcriptCutForMessage(messages, messageId),
      revertTurns(messages, info.time.created), directory, assertRuntime);
    useInputStore.setState({ pendingComposerRestore: { target, ...draft } });
    restoreContextPartsToInput(contextCarriersForMessage(messages, messageId), { directory, sessionKey: sessionId });
    refreshRevertedFiles(directory);
    const filesUnchanged = await revertLeftFilesUnchanged(sessionId, staged, directory).catch(() => !staged.snapshot);
    return { filesUnchanged, text: draft.text };
  });
};

const restore: NonNullable<NonNullable<ChatData["messageActions"]>["restore"]> = (sessionId, directory, isCurrent) => {
  const currentRuntime = captureChatRuntime();
  const assertRuntime = () => {
    if (!currentRuntime()) throw new Error("Runtime changed while restoring");
  };
  return runRevertOperation(sessionId, async () => {
    if (!isCurrent()) throw new Error("Source session changed before restoring");
    const descendants = await readSessionDescendants(sessionId, directory, assertRuntime);
    for (const child of descendants) {
      if (!child.revert) continue;
      const childDirectory = child.directory || directory;
      assertRuntime();
      try {
        await opencodeClient.clearRevert(child.id, childDirectory);
        assertRuntime();
        refreshRevertedFiles(childDirectory);
      } catch (error) {
        assertRuntime();
        console.warn("[revert] Could not restore a descendant session:", error);
      }
    }
    assertRuntime();
    await opencodeClient.clearRevert(sessionId, directory);
    assertRuntime();
    refreshRevertedFiles(directory);
  });
};

function listedSessions(): readonly ListedSession[] {
  const rows: ListedSession[] = [...listed().items];
  const known = new Set(rows.map((row) => row.id));
  for (const entry of byDirectory().entries) {
    for (const item of entry.items) {
      if (known.has(item.id)) continue;
      known.add(item.id);
      const row: ListedSession = item;
      rows.push({ ...row, directory: row.directory ?? entry.directory });
    }
  }
  return rows;
}

export function createNativeChatData(): ChatData {
  return {
    opened: live,
    connectionError: () => {
      const current = status();
      return current.state === "down" && current.error ? current.error : null;
    },
    sessions: listedSessions,
    openSession: (sessionId) => Data.openSession(sessionId),
    persisted: persistedTranscript,
    loadOlder: (sessionId) => Data.loadOlder(sessionId),
    checkMessage: async (sessionId, messageId, directory) => {
      try {
        await opencodeClient.getSessionMessage(sessionId, messageId, directory ?? undefined);
        return "exists";
      } catch (error) {
        return isOpencodeNotFound(error) ? "missing" : "unknown";
      }
    },
    sessionMissing: async (sessionId, directory) => {
      const runtimeKey = getRuntimeKey();
      try {
        await opencodeClient.getSession(sessionId, directory);
      } catch (error) {
        if (!(error instanceof Error) || !isOpencodeNotFound(error) || isLocationNotFoundError(error) || getRuntimeKey() !== runtimeKey) return;
        persistedTranscript.forget(sessionId);
        reconcileExternallyDeletedSession({ runtimeKey, directory, sessionId });
        await Workspace.refreshSessions(directory);
      }
    },
    abort: (sessionId) => Data.abort(sessionId),
    source: liveSource(),
    contexts: loadContextRecords,
    messageActions: {
      readSession: (sessionId, directory) => opencodeClient.getSession(sessionId, directory),
      readText: async (sessionId, messageId, directory) => {
        const { info, parts } = await opencodeClient.getSessionMessage(sessionId, messageId, directory);
        if (info.role === "assistant") return flattenAssistantTextParts(parts).trim();
        return parts.flatMap((part) => part.type === "text" ? [part.text] : []).join("\n").trim();
      },
      setPin: setContextObligatoryMessage,
      revert: revertToPrompt,
      restore,
      startFromAnswer: async (sessionId, answer, directory, execution, isCurrent) => {
        if (!isCurrent() || !answer.trim() || !execution.instructions.trim()) return null;
        const runtimeKey = getRuntimeKey();
        const runtimeIsCurrent = captureChatRuntime();
        const model = { providerID: execution.providerID, id: execution.modelID, variant: execution.variant || undefined };
        const agent = execution.agent || undefined;
        const text = composeForkSessionMessage(execution.instructions, answer);
        const project = execution.createWorktree ? answerForkProject(sessionId, directory) : null;
        if (execution.createWorktree && (!project || traitsOf(directory).isolated || traitsOf(project.path).isolated)) {
          throw new Error("Cannot create a worktree from this session");
        }
        let createdWorktree: WorktreeMetadata | null = null;
        let startDirectory = directory;
        let session: Session;
        try {
          if (project) {
            const [{ generateBranchName }, { getWorktreeSetupWaitEnabled }, { resolveWorktreeSetupCommands },
              { createWorktreeWithDefaults }, { waitForWorktreeBootstrap }, { resolveCreatedWorktreeStartDirectory }] = await Promise.all([
              import("@/lib/git/branchNameGenerator"),
              import("@/lib/openchamberConfig"),
              import("@/lib/sharedTrustConfirmation"),
              import("@/lib/worktrees/worktreeCreate"),
              import("@/lib/worktrees/worktreeBootstrap"),
              import("@/lib/worktrees/worktreeStartDirectory"),
            ]);
            if (!isCurrent()) return null;
            const branchName = generateBranchName();
            const setupCommands = await resolveWorktreeSetupCommands(project);
            if (!isCurrent()) return null;
            createdWorktree = await createWorktreeWithDefaults(project, {
              preferredName: branchName,
              mode: "new",
              branchName,
              worktreeName: branchName,
              setupCommands,
              returnAfterDirectoryCreated: true,
            });
            if (!runtimeIsCurrent()) return null;
            if (await getWorktreeSetupWaitEnabled(project)) await waitForWorktreeBootstrap(createdWorktree.path);
            if (!runtimeIsCurrent()) return null;
            startDirectory = await resolveCreatedWorktreeStartDirectory(project, createdWorktree);
          }
          if (!runtimeIsCurrent()) return null;
          session = await opencodeClient.createSession({ agent, model }, startDirectory);
        } catch (error) {
          if (project && createdWorktree && runtimeIsCurrent()) {
            const { removeProjectWorktree } = await import("@/lib/worktrees/worktreeManager");
            if (runtimeIsCurrent()) await removeProjectWorktree(project, createdWorktree, { deleteLocalBranch: true }).catch(() => undefined);
          }
          throw error;
        }
        if (!runtimeIsCurrent()) return null;
        const target = session.directory || startDirectory;
        if (createdWorktree) useSessionUIStore.getState().setWorktreeMetadata(session.id, { ...createdWorktree, kind: "standard" }, target);
        useGlobalSessionsStore.getState().upsertSession(session);
        const tokenBudget = defaultGoalBudget();
        if (execution.runAsGoal) {
          const objective = await resolveGoalObjective(text, target);
          if (!runtimeIsCurrent()) return null;
          await setSessionGoal(session.id, target, { objective, tokenBudget }, null);
        }
        if (!runtimeIsCurrent()) return null;
        await opencodeClient.sendMessage({
          runtimeKey,
          id: session.id,
          providerID: model.providerID,
          model,
          agent,
          directory: target,
          text,
          context: execution.runAsGoal ? [{ text: sessionGoalIntro(tokenBudget) }] : undefined,
        });
        return isCurrent() ? session : null;
      },
      fork: async (sessionId, messageId, directory, after, isCurrent) => {
        const runtimeKey = getRuntimeKey();
        const runtimeIsCurrent = captureChatRuntime();
        const assertRuntime = () => {
          if (!runtimeIsCurrent()) throw new Error("Runtime changed while forking a session");
        };
        const newestFirst: Message[] = [];
        const prompt: { parts?: Part[] } = {};
        let found = false;
        await findMessagePageItem(sessionId, ({ info, parts }) => {
          newestFirst.push(info);
          if (found) return info.role !== "synthetic";
          if (info.id !== messageId) return false;
          if (!after) {
            if (info.role !== "user") throw new Error("Fork source is not a prompt");
            prompt.parts = parts;
          }
          found = true;
          return after;
        }, { order: "desc", requireComplete: true, isCurrent }, directory);
        const promptDraft = prompt.parts ? await promptDraftFromParts(prompt.parts) : null;
        if (!found || !isCurrent()) return null;
        const messages = newestFirst.reverse();
        const before = after ? transcriptCutAfterMessage(messages, messageId) : transcriptCutForMessage(messages, messageId);
        const fork = await forkAtTranscriptCut(sessionId, before, directory, isCurrent);
        if (!runtimeIsCurrent()) return null;
        await applyForkInheritance(sessionId, fork, {
          readGoalId: async (id) => { assertRuntime(); return getSessionGoal(await opencodeClient.getSession(id, directory))?.id ?? null; },
          readObjective: async (id) => { assertRuntime(); return fetchGoalObjectiveContent(id); },
          writeObjective: async (id, text) => { assertRuntime(); return writeGoalObjectiveFile(id, text); },
          patchMetadata: async (id, update, condition) => { assertRuntime(); await patchSessionMetadata(id, directory, update, runtimeKey, condition); },
          isCurrent: runtimeIsCurrent,
          setPermissions: async (id, rules) => { assertRuntime(); await opencodeClient.setSessionPermissions(id, rules, directory); },
          readMessages: (id) => readForkMessages(id, directory, () => !runtimeIsCurrent()),
        });
        if (!isCurrent()) return null;
        const sessions = useGlobalSessionsStore.getState();
        if (!sessions.entityById.has(fork.id)) sessions.upsertSession(fork);
        if (promptDraft) {
          const target = createChatDraftIdentity(runtimeKey, fork.directory || directory, fork.id);
          if (!target) throw new Error("Forked session has no composer directory");
          useInputStore.setState({ pendingComposerRestore: { target, ...promptDraft } });
          restoreContextPartsToInput(contextCarriersForMessage(messages, messageId), { directory: target.directory, sessionKey: fork.id });
        }
        return fork;
      },
    },
  };
}
