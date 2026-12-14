import { useCallback, useMemo, useState } from "react";

import { suggestPlanTitleFromText } from "@/lib/messages/messageText";
import type { useProjectContextStore } from "@/stores/useProjectContextStore";

import { t } from "../../../../../lib/i18n";
import { toast } from "../../../../../ui/toast";

type CreatePlan = ReturnType<typeof useProjectContextStore.getState>["createPlan"];

type PlanActionsOptions = {
  assistantPlanText: string;
  currentProjectRef: Parameters<CreatePlan>[0] | null;
  onSaved?: () => void;
  createPlan?: CreatePlan;
};

export function useAssistantPlanActions({ assistantPlanText, currentProjectRef, onSaved, createPlan }: PlanActionsOptions) {
  const [isPlanDialogOpen, setIsPlanDialogOpen] = useState(false);
  const [isPlanDialogMounted, setIsPlanDialogMounted] = useState(false);
  const [isSavingPlan, setIsSavingPlan] = useState(false);
  const suggestedPlanTitle = useMemo(
    () => isPlanDialogMounted ? suggestPlanTitleFromText(assistantPlanText) : "",
    [assistantPlanText, isPlanDialogMounted],
  );

  const handleSaveAsPlanClick = useCallback(() => {
    if (!assistantPlanText.trim()) return;
    setIsPlanDialogMounted(true);
    setIsPlanDialogOpen(true);
  }, [assistantPlanText]);

  const handleConfirmSaveAsPlan = useCallback(async (title: string) => {
    if (!assistantPlanText.trim()) return;
    if (!currentProjectRef) {
      toast.error(t("chat.messageBody.toast.noProject"));
      return;
    }

    setIsSavingPlan(true);
    try {
      const created = await createPlan?.(currentProjectRef, { title, body: assistantPlanText });
      if (!created) {
        toast.error(t("chat.messageBody.toast.savePlanFailed"));
        return;
      }
      if (onSaved) onSaved();
      else setIsPlanDialogOpen(false);
      toast.success(t("chat.messageBody.toast.planSaved"));
    } finally {
      setIsSavingPlan(false);
    }
  }, [assistantPlanText, currentProjectRef, onSaved, createPlan]);

  return {
    isPlanDialogOpen,
    setIsPlanDialogOpen,
    isPlanDialogMounted,
    suggestedPlanTitle,
    isSavingPlan,
    handleSaveAsPlanClick,
    handleConfirmSaveAsPlan,
  };
}
