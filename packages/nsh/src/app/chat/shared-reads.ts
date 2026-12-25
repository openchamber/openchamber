import { opencodeClient } from "@/lib/opencode/client";
import type { Session } from "@/lib/opencode/model";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { getRuntimeKey } from "../../state/runtime-switch";

const SAME_OPENING_MS = 100;

export function sharedWhileOut<T>(read: (sessionId: string, directory: string | null) => Promise<T>) {
  const out = new Map<string, { answer: Promise<T>; startedAt: number }>();
  return (sessionId: string, directory: string | null, fresh = false): Promise<T> => {
    const key = JSON.stringify([getRuntimeKey(), directory, sessionId]);
    const known = out.get(key);
    if (!fresh && known && Date.now() - known.startedAt < SAME_OPENING_MS) return known.answer;
    const answer = read(sessionId, directory);
    const forget = () => {
      if (out.get(key)?.answer === answer) out.delete(key);
    };
    out.set(key, { answer, startedAt: Date.now() });
    answer.then(forget, forget);
    return answer;
  };
}

export const readSessionOnce: (sessionId: string, directory: string | null) => Promise<{ session: Session; metadataBefore: Session["metadata"] }> =
  sharedWhileOut(async (sessionId, directory) => {
    const metadataBefore = useGlobalSessionsStore.getState().entityById.get(sessionId)?.metadata;
    return { session: await opencodeClient.getSession(sessionId, directory), metadataBefore };
  });
