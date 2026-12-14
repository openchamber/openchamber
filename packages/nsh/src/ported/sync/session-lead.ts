import { z } from "zod";

import type { Session } from "@/lib/opencode/model";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { runtimeFetch } from "@/lib/runtime-fetch";
import { withSessionLead } from "@/lib/sessionLead";
import { syncSessionKnowledge } from "@/lib/sessionKnowledgeApi";

import { patchSessionMetadata } from "./session-metadata";

// packages/ui's sync/session-lead, the two actions the session menus take,
// written over ./session-metadata instead of sync/session-actions (hot).

export async function setSessionLead(
  sessionId: string,
  directory: string | null | undefined,
  lead: boolean,
): Promise<Session | null> {
  const runtimeKeyAtClick = getRuntimeKey();
  try {
    const updated = await patchSessionMetadata(sessionId, directory, (metadata) => withSessionLead(metadata, lead, Date.now()), runtimeKeyAtClick);
    await syncSessionKnowledge(updated.directory || directory, sessionId, undefined, runtimeKeyAtClick);
    return updated;
  } catch (error) {
    if (getRuntimeKey() !== runtimeKeyAtClick) return null;
    throw error;
  }
}

const controlErrorSchema = z.object({ error: z.string() });

async function runLeadAction(action: string, input: Record<string, string | number | null | readonly string[]>): Promise<void> {
  const response = await runtimeFetch("/api/openchamber/control", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, input }),
  });
  if (response.ok) return;
  const body = controlErrorSchema.safeParse(await response.json().catch(() => null));
  throw new Error(body.data?.error ?? `${action} failed with ${response.status}`);
}

export function handSessionToLead(sessionId: string, leadId: string): Promise<void> {
  return runLeadAction("lead.handover", { sessionId, leadId });
}
