import type { PartShell } from "openchamber-native";
import { z } from "zod";

import type { ToolPart } from "@/lib/opencode/model";
import { renderedPage } from "@/lib/opencode/tools";

const jsonRecord = z.record(z.string(), z.json());
const toolPayload = z.object({
  input: jsonRecord.catch({}),
  metadata: jsonRecord.optional().catch(undefined),
  callID: z.string().catch(""),
  status: z.enum(["pending", "running", "completed", "error"]).optional().catch(undefined),
});

/**
 * React repairs a turn the session left unfinished as soon as it is idle
 * (sync/interrupted-turn-recovery.ts): the assistant message gets an aborted error and every tool part
 * still pending or running becomes an error, "Interrupted". A page that asked a question therefore reads
 * as not answered, not as waiting for an answer that can no longer come. `turnLive` carries that idle
 * fact: only the running turn of a busy session may show a call as still running.
 */
export function readShownPage(part: PartShell, readToolState: (id: string) => string | null, turnLive = true) {
  if (part.kind !== "tool" || part.tool !== "openchamber_render") return null;
  if (part.status === "pending") return null;
  const raw = readToolState(part.id);
  if (!raw) return null;
  let decoded: unknown;
  try {
    decoded = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsed = toolPayload.safeParse(decoded);
  if (!parsed.success) return null;
  const stored = parsed.data.status ?? part.status;
  if (stored !== "running" && stored !== "completed" && stored !== "error") return null;
  const status = stored === "running" && !turnLive ? "error" : stored;
  const { input, metadata, callID } = parsed.data;
  const time = { start: part.started ?? 0, end: part.ended ?? 0 };
  const fields = { input, metadata, time };
  const state: ToolPart["state"] = status === "completed" ? { status, ...fields, output: "" }
    : status === "error" ? { status, ...fields, error: stored === "error" ? "" : "Interrupted" }
    : { status, ...fields };
  const page = renderedPage(part.tool, state);
  if (!page) return null;
  return {
    part: { type: "tool", id: part.id, messageID: part.messageId, tool: part.tool, callID, state } satisfies Omit<ToolPart, "sessionID">,
    waits: page.ask.kind === "waiting",
    block: page.ui !== undefined,
  };
}
