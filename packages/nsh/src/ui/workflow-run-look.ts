import { workflowRunLook } from "@/components/chat/workflows/workflowRunPresentation";
import type { WorkflowRunState } from "@/lib/workflows/model";

import type { I18nKey } from "../lib/i18n";
import { icons, type IconName } from "./icons";

type RunStateKey = Extract<I18nKey, `chat.workflow.state.${string}`>;

const isIconName = (name: string): name is IconName => Object.hasOwn(icons, name);
const isRunStateKey = (key: string): key is RunStateKey => key.startsWith("chat.workflow.state.");

export function runLook(state: WorkflowRunState): { icon: IconName; color?: string; labelKey: RunStateKey } {
  const { icon, color, labelKey } = workflowRunLook(state);
  if (!isIconName(icon) || !isRunStateKey(labelKey)) throw new Error(`Unknown workflow state look: ${state}`);
  return color ? { icon, color, labelKey } : { icon, labelKey };
}
