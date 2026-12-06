import { z } from 'zod';
import { runtimeFetch } from '@/lib/runtime-fetch';

const ObjectiveResponseSchema = z.object({ content: z.string() });
const CheckedWriteSchema = z.object({ goalId: z.string() });


const objectiveUrl = (sessionId: string): string =>
  `/api/goals/objective/${encodeURIComponent(sessionId)}`;

const putObjective = async (sessionId: string, body: { content: string; goalId?: string }) => {
  try {
    return await runtimeFetch(objectiveUrl(sessionId), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    return null;
  }
};

export async function writeGoalObjectiveFile(sessionId: string, content: string): Promise<boolean> {
  return Boolean((await putObjective(sessionId, { content }))?.ok);
}

export async function writeEditedGoalObjectiveFile(sessionId: string, content: string, goalId: string): Promise<'checked' | 'written' | 'refused' | 'failed'> {
  const response = await putObjective(sessionId, { content, goalId });
  if (response?.status === 409) return 'refused';
  if (!response?.ok) return 'failed';
  const checked = CheckedWriteSchema.safeParse(await response.json().catch(() => null));
  return checked.success && checked.data.goalId === goalId ? 'checked' : 'written';
}

export function deleteGoalObjectiveFile(sessionId: string): void {
  void runtimeFetch(objectiveUrl(sessionId), { method: 'DELETE' }).catch(() => undefined);
}

export async function fetchGoalObjectiveContent(sessionId: string): Promise<string | null> {
  try {
    const response = await runtimeFetch(objectiveUrl(sessionId));
    if (!response.ok) return null;
    const parsed = ObjectiveResponseSchema.safeParse(await response.json().catch(() => null));
    return parsed.success ? parsed.data.content : null;
  } catch {
    return null;
  }
}
