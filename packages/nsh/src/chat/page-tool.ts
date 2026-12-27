import type { PartShell } from "openchamber-native";
import { z } from "zod";

import type { ToolPart } from "@/lib/opencode/model";
import { replacesScriptRow, scriptCards } from "@/lib/opencode/script-cards";
import { generatedImagePaths, renderedPage, requestedSecret, requestedSecretForget, requestedSecretRun } from "@/lib/opencode/tools";

const jsonRecord = z.record(z.string(), z.json());
const toolPayload = z.object({
  input: jsonRecord.catch({}),
  metadata: jsonRecord.optional().catch(undefined),
  callID: z.string().catch(""),
  status: z.enum(["pending", "running", "completed", "error"]).optional().catch(undefined),
});

type ShownPart = Omit<ToolPart, "sessionID">;

/**
 * React repairs a turn the session left unfinished as soon as it is idle
 * (sync/interrupted-turn-recovery.ts): the assistant message gets an aborted error and every tool part
 * still pending or running becomes an error, "Interrupted". A page that asked a question therefore reads
 * as not answered, not as waiting for an answer that can no longer come. `turnLive` carries that idle
 * fact: only the running turn of a busy session may show a call as still running.
 */
function readShownPart(part: PartShell, tool: string, readToolState: (id: string) => string | null, turnLive: boolean, output: () => string): ShownPart | null {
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
  const state: ToolPart["state"] = status === "completed" ? { status, ...fields, output: output() }
    : status === "error" ? { status, ...fields, error: stored === "error" ? "" : "Interrupted" }
    : { status, ...fields };
  return { type: "tool", id: part.id, messageID: part.messageId, tool, callID, state };
}

const CARD_TOOLS = new Set(["openchamber_secret", "openchamber_image"]);

export type ShownBlock = { kind: "page" | "card"; part: ShownPart; waits: boolean; block?: boolean };
export type ShownBlocks = {
  blocks: readonly ShownBlock[];
  replacesRow: boolean;
};

function blockOf(part: ShownPart): ShownBlock | null {
  const { tool, state } = part;
  const page = renderedPage(tool, state);
  if (page) return { kind: "page", part, waits: page.ask.kind === "waiting", block: page.ui !== undefined };
  if (!CARD_TOOLS.has(tool)) return null;
  const waits = requestedSecret(tool, state) !== null || requestedSecretRun(tool, state) !== null || requestedSecretForget(tool, state);
  return waits || generatedImagePaths(tool, state).length > 0 ? { kind: "card", part, waits } : null;
}

export function readShownBlocks(part: PartShell, readToolState: (id: string) => string | null, readOutput: (id: string) => string | null, turnLive = true): ShownBlocks | null {
  if (part.kind !== "tool" || !part.tool) return null;
  const script = part.tool === "execute";
  if (!script && part.tool !== "openchamber_render" && !CARD_TOOLS.has(part.tool)) return null;
  const readsOutput = CARD_TOOLS.has(part.tool);
  const shown = readShownPart(part, part.tool, readToolState, turnLive, () => (readsOutput ? readOutput(part.id) ?? "" : ""));
  if (!shown) return null;
  if (!script) {
    const block = blockOf(shown);
    return block && { blocks: [block], replacesRow: true };
  }
  const whole: ToolPart = { ...shown, sessionID: "" };
  const cards = scriptCards(whole);
  const blocks = cards.flatMap((card) => blockOf(card) ?? []);
  return blocks.length > 0 ? { blocks, replacesRow: replacesScriptRow(whole, cards) } : null;
}
