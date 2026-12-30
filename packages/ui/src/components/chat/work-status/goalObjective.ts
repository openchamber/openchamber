import { useSessionGoal } from '@/hooks/useSessionGoal';

export const useWorkStatusGoalObjective = (sessionId: string | null, directory: string | null): string | null => {
  const { goal, enabled } = useSessionGoal(sessionId ?? '', directory ?? undefined);
  return sessionId && enabled && goal ? goal.objective?.trim() || null : null;
};
