import { useSessionGoalArmStore } from "@/stores/useSessionGoalArmStore";
import { resolveGoalObjective } from "@/sync/session-ui-store";

import { t } from "../../lib/i18n";
import { defaultGoalBudget, sessionGoalIntro, setSessionGoal } from "./goal-actions";

export function takeArmedGoal(text: string, isCurrent: () => boolean) {
  if (!text.trim()) return null;
  const { armed, objectiveOverride } = useSessionGoalArmStore.getState().consume();
  if (!armed) return null;
  const tokenBudget = defaultGoalBudget();
  let saved = false;
  return {
    synthetic: [sessionGoalIntro(tokenBudget)],
    save: async (id: string, directory: string) => {
      try {
        const objective = objectiveOverride?.trim() || await resolveGoalObjective(text, directory);
        if (!isCurrent()) return;
        await setSessionGoal(id, directory, { objective, tokenBudget }, null);
      } catch {
        throw new Error(t("chat.goal.toast.actionFailed"));
      }
      saved = true;
    },
    restore: () => {
      if (saved || !isCurrent()) return;
      const store = useSessionGoalArmStore.getState();
      if (!store.armed) store.setArmed(true, objectiveOverride);
    },
  };
}
