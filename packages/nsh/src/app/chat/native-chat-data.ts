import { Data, Workspace } from "openchamber-native";

import { createChatDraftIdentity } from "@/lib/chatDraftPersistence";
import { fetchGoalObjectiveContent, writeGoalObjectiveFile } from "@/lib/goalObjectiveFiles";
import { composeForkSessionMessage } from "@/lib/messages/executionMeta";
import { flattenAssistantTextParts } from "@/lib/messages/messageText";
import { traitsOf } from "@/lib/locations/traits";
import { isOpencodeNotFound, opencodeClient } from "@/lib/opencode/client";
import { isLocationNotFoundError } from "@/lib/opencode/location-errors";
import { findMessagePageItem } from "@/lib/opencode/messagePaging";
import type { Message, Part, Session } from "@/lib/opencode/model";
import { readSubagentRun } from "@/lib/opencode/subagent-run";
import { applyForkInheritance } from "@/lib/sessionForkInheritance";
import { getSessionGoal } from "@/lib/sessionGoalMetadata";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useInputStore } from "@/sync/input-store";
import { resolveGoalObjective, useSessionUIStore } from "@/sync/session-ui-store";
import type { WorktreeMetadata } from "@/types/worktree";
import { readForkMessages } from "@/sync/session-metadata-helpers";
import { forkAtTranscriptCut, transcriptCutAfterMessage, transcriptCutForMessage } from "@/sync/transcript-cut";

import { waitingPromptText } from "../../chat/pending-prompts";
import { sessions as listed, status, transcript as live } from "../../sources/desktop-data";
import { liveSource } from "../../sources/live-source";
import { contextCarriersForMessage, patchSessionMetadata, reconcileExternallyDeletedSession, restoreContextPartsToInput, setContextObligatoryMessage } from "../../state/native-session-actions";
import { getRuntimeKey } from "../../state/runtime-switch";
import { defaultGoalBudget, sessionGoalIntro, setSessionGoal } from "../goals/goal-actions";
import type { ChatData, ListedSession } from "./chat-data";
import { answerForkProject } from "./chat-data";
import { neighbourWasRead } from "./history-window";
import { persistedTranscript } from "./persisted-transcript";
import { sessionsByDirectory as byDirectory, unreadHistory } from "../../sources/native-signals";
import { captureChatRuntime, promptDraftFromParts, restoreReverted, revertToPrompt } from "./rewind";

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
    unreadHistory: () => unreadHistory().open,
    connectionError: () => {
      const current = status();
      return current.state === "down" && current.error ? current.error : null;
    },
    sessions: listedSessions,
    openSession: (sessionId) => Data.openSession(sessionId),
    readAgain: (sessionId) => Data.readSessionAgain(sessionId),
    persisted: persistedTranscript,
    wasReadAhead: neighbourWasRead,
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
    messageActions: {
      readSession: (sessionId, directory) => opencodeClient.getSession(sessionId, directory),
      readText: async (sessionId, messageId, directory) => {
        const waiting = waitingPromptText(messageId);
        if (waiting !== null) return waiting;
        const { info, parts } = await opencodeClient.getSessionMessage(sessionId, messageId, directory);
        if (info.role === "assistant") return flattenAssistantTextParts(parts).trim();
        return parts.flatMap((part) => part.type === "text" ? [part.text] : []).join("\n").trim();
      },
      setPin: setContextObligatoryMessage,
      revert: revertToPrompt,
      restore: restoreReverted,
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
            if (info.role === "user") prompt.parts = parts;
            else if (!readSubagentRun(info)) throw new Error("Fork source is not a prompt or a subagent run");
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
