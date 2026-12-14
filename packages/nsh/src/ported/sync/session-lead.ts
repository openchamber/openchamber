import { z } from "zod";

import { runtimeFetch } from "@/lib/runtime-fetch";

// packages/ui's sync/session-lead handSessionToLead. Its module also writes
// session metadata through sync/session-actions, which carries the per-event
// sync layer NSH runs in Rust (shared-modules.json "hot").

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
