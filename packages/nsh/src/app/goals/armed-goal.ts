import type { ChatDraftIdentity } from "@/lib/chatDraftPersistence";
import { holdForDraft } from "@/stores/useHeldQueuedSendStore";
import { useSessionGoalArmStore } from "@/stores/useSessionGoalArmStore";
import type { QueuedMessageGoal } from "@/stores/messageQueueStore";
import { resolveGoalObjective } from "@/sync/session-ui-store";

import { t } from "../../lib/i18n";
import { defaultGoalBudget, sessionGoalIntro, setSessionGoal } from "./goal-actions";

export function goalOfSend(goal: QueuedMessageGoal, isCurrent: () => boolean) {
  const { tokenBudget } = goal;
  return {
    synthetic: [sessionGoalIntro(tokenBudget)],
    save: async (text: string, id: string, directory: string) => {
      try {
        const objective = goal.objective?.trim() || await resolveGoalObjective(text, directory);
        if (!isCurrent()) return;
        await setSessionGoal(id, directory, { objective, tokenBudget }, null);
      } catch {
        throw new Error(t("chat.goal.toast.actionFailed"));
      }
    },
  };
}

export function takeGoalArm(text: string) {
  if (!text.trim()) return null;
  const { armed, objectiveOverride } = useSessionGoalArmStore.getState().consume();
  if (!armed) return null;
  const goal: QueuedMessageGoal = { tokenBudget: defaultGoalBudget() };
  if (objectiveOverride?.trim()) goal.objective = objectiveOverride;
  return {
    goal,
    restore: (draft: ChatDraftIdentity | null) => {
      if (draft) holdForDraft(draft, { goal: { objective: objectiveOverride }, synthetic: [] });
      else if (!useSessionGoalArmStore.getState().armed) useSessionGoalArmStore.getState().setArmed(true, objectiveOverride);
    },
  };
}

export function takeArmedGoal(text: string, isCurrent: () => boolean) {
  const arm = takeGoalArm(text);
  if (!arm) return null;
  const run = goalOfSend(arm.goal, isCurrent);
  let saved = false;
  return {
    synthetic: run.synthetic,
    save: async (id: string, directory: string) => {
      await run.save(text, id, directory);
      saved = true;
    },
    restore: (draft: ChatDraftIdentity | null) => {
      if (!saved) arm.restore(draft);
    },
  };
}
