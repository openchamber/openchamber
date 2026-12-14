import { z } from "zod";

import { getDeferredSafeStorage } from "@/stores/utils/safeStorage";

export const PROJECT_ACTIVE_SESSION_STORAGE_KEY = "oc.sessions.activeSessionByProject";
const activeSessionByProjectSchema = z.record(z.string(), z.string().min(1).catch(""));

export function readActiveSessionByProject(storage: ReturnType<typeof getDeferredSafeStorage> = getDeferredSafeStorage()): Map<string, string> {
  try {
    const raw = storage.getItem(PROJECT_ACTIVE_SESSION_STORAGE_KEY);
    if (!raw) return new Map();
    const parsed = activeSessionByProjectSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return new Map();
    return new Map(Object.entries(parsed.data).filter(([, sessionId]) => sessionId !== ""));
  } catch {
    return new Map();
  }
}

export function writeActiveSessionByProject(value: ReadonlyMap<string, string>, storage: ReturnType<typeof getDeferredSafeStorage> = getDeferredSafeStorage()): void {
  try {
    storage.setItem(PROJECT_ACTIVE_SESSION_STORAGE_KEY, JSON.stringify(Object.fromEntries(value.entries())));
  } catch {
    return;
  }
}
