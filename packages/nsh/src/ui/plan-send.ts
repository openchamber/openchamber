import { resolveExecutionForDirectory } from "@/components/session/todoSendExecution";
import { openPlanInParallelComposer, renderPlanSendPrompt } from "@/components/views/planSendPrompt";
import { CHAT_DRAFT_PROJECT_ID } from "@/lib/chatDirectories";
import { generateBranchName } from "@/lib/git/branchNameGenerator";
import { loadMagicPrompts, type MagicPromptSnapshot } from "@/lib/magicPrompts";
import type { ProjectRef } from "@/lib/projectContextApi";
import { createWorktreeSessionForNewBranch } from "@/lib/worktreeSessionCreator";
import { useConfigStore } from "@/stores/useConfigStore";
import { useProjectContextStore } from "@/stores/useProjectContextStore";
import { useSessionGoalArmStore } from "@/stores/useSessionGoalArmStore";
import { useSelectionStore } from "@/sync/selection-store";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../lib/i18n";
import type { PlanViewProps } from "./plan-view";
import { toast } from "./toast";

type PlanSendHost = Pick<PlanViewProps, "confirmPlanSend" | "runOnSeveralModels">;

const goalObjective = (title: string, path: string | null, content: string): string => [
  `Implement the plan "${title}" end-to-end${path ? ` (plan file: ${path})` : " (the full plan follows)"}.`,
  path
    ? "Re-read that file for full details — it is the source of truth."
    : "The full plan follows in this message and is the source of truth.",
  "",
  content,
].join("\n");

async function readMagicPrompts(directory: string): Promise<MagicPromptSnapshot | null> {
  try {
    return await loadMagicPrompts(directory);
  } catch (error) {
    toast.error(t("magicPrompts.toast.loadFailed"), { description: error instanceof Error ? error.message : undefined });
    return null;
  }
}

/**
 * The plan view's send host, reading the same stores and shared helpers as React's PlanView: the plan
 * goes to a plain session or to a session created on a new branch's worktree, then the plan's prompt is
 * sent, the plan is linked to that session and an Implement run can start as the session's goal.
 */
export function planSendHost(projectRef: ProjectRef, planId: string | null): PlanSendHost {
  const projectPath = projectRef.path;
  const managedChatPlan = projectRef.id === CHAT_DRAFT_PROJECT_ID;

  const confirmPlanSend: NonNullable<PlanViewProps["confirmPlanSend"]> = async (request) => {
    if (managedChatPlan) return false;
    const prompts = await readMagicPrompts(projectPath);
    if (!prompts) return false;
    const { visiblePrompt, planSubstance } = renderPlanSendPrompt(prompts, request.action, { title: request.title, path: request.path, content: request.content });
    const syntheticParts = [{ synthetic: true, text: planSubstance }];
    request.routeToChat();

    let sessionId: string | null = null;
    let directoryHint = projectPath;
    let execution = request.execution;

    if (request.target === "worktree") {
      const created = await createWorktreeSessionForNewBranch(projectPath, generateBranchName());
      if (!created?.id) return false;
      sessionId = created.id;
      directoryHint = created.directory;
      execution = await resolveExecutionForDirectory(created.directory, request.execution);
    } else {
      const store = useSessionUIStore.getState();
      const created = await store.createSession(undefined, projectPath, undefined, {
        model: { providerID: execution.providerID, id: execution.modelID, variant: execution.variant || undefined },
        agent: execution.agent.trim() || undefined,
      });
      if (!created?.id) return false;
      sessionId = created.id;
      directoryHint = created.directory ?? projectPath;
      store.initializeNewOpenChamberSession(created.id, useConfigStore.getState().agents ?? []);
    }
    if (!sessionId) return false;

    const agentName = execution.agent.trim();
    const selection = useSelectionStore.getState();
    selection.saveSessionModelSelection(sessionId, execution.providerID, execution.modelID);
    if (agentName) {
      selection.saveSessionAgentSelection(sessionId, agentName);
      selection.saveAgentModelForSession(sessionId, agentName, execution.providerID, execution.modelID);
      selection.saveAgentModelVariantForSession(sessionId, agentName, execution.providerID, execution.modelID, execution.variant || undefined);
    }

    useSessionUIStore.getState().setCurrentSession(sessionId, directoryHint);
    if (planId) void useProjectContextStore.getState().linkPlanSession(projectRef, planId, sessionId);
    const runAsGoal = execution.runAsGoal === true;
    useSessionGoalArmStore.getState().setArmed(runAsGoal, runAsGoal ? goalObjective(request.title, request.path, request.content) : null);
    await useSessionUIStore.getState().sendMessage(
      visiblePrompt,
      execution.providerID,
      execution.modelID,
      agentName || undefined,
      undefined,
      undefined,
      syntheticParts,
      execution.variant || undefined,
    );
    return true;
  };

  const runOnSeveralModels: NonNullable<PlanViewProps["runOnSeveralModels"]> = async (request) => {
    if (managedChatPlan || !planId) return;
    const prompts = await readMagicPrompts(projectPath);
    if (!prompts) return;
    request.routeToChat();
    openPlanInParallelComposer(
      prompts,
      { title: request.title, path: request.path, content: request.content },
      { projectRef, planId },
    );
  };

  return { confirmPlanSend, runOnSeveralModels };
}
