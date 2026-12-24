import type { WorkStatusSectionId } from "@/components/chat/work-status/sections";
import { selectWorkflowsShown } from "@/lib/workflows/availability";
import { selectSessionTodosOn, useSessionTodosStore } from "@/stores/useSessionTodosStore";
import { useUIStore } from "@/stores/useUIStore";

import { memo } from "../state/bind";

const sameIds = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id, index) => id === b[index]);

export const unavailableWorkStatusSections = (sessionId: () => string | null) => memo((): WorkStatusSectionId[] => [
  ...(useUIStore((state) => state.isMobile) ? ["usage" as const] : []),
  ...(useUIStore(selectWorkflowsShown) ? [] : ["workflows" as const]),
  ...(useSessionTodosStore(selectSessionTodosOn(sessionId())) ? [] : ["tasks" as const]),
], sameIds);
