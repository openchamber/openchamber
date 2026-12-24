import { z } from "zod";

import { readTaskTagSessionIdFromOutput } from "@/components/chat/message/parts/taskSessionIdParser";
import type { Session, ToolPart } from "@/lib/opencode/model";
import { isSubagentTool, normalizeToolName } from "@/lib/opencode/tools";

const sessionId = z.string().trim().min(1).optional().catch(undefined);
const linkSchema = z.object({ sessionID: sessionId, sessionId }).catch({});

const linkOf = (record: ToolPart["state"]["input"] | undefined) => {
  const link = linkSchema.parse(record ?? {});
  return link.sessionID ?? link.sessionId;
};
const reportedLink = ({ state }: ToolPart) => state.status === "pending" ? undefined : linkOf(state.metadata);

const metadataLink = (output: string) => {
  const block = /<task_metadata>\s*([\s\S]*?)\s*<\/task_metadata>/i.exec(output)?.[1];
  if (!block) return undefined;
  try {
    const link = linkSchema.parse(JSON.parse(block));
    return link.sessionID ?? link.sessionId;
  } catch {
    return undefined;
  }
};
const outputLink = (output: string) => metadataLink(output)
  ?? /task_id\s*:\s*([\w-]+)/i.exec(output)?.[1]
  ?? /session[_\s-]?id\s*:\s*([\w-]+)/i.exec(output)?.[1]
  ?? (readTaskTagSessionIdFromOutput(output)?.trim() || undefined);

export const linkedChildSession = (part: ToolPart, output?: () => string | undefined): string | undefined =>
  reportedLink(part) ?? outputLink(output?.() ?? "") ?? linkOf({ sessionID: part.state.input.sessionID });

export function runningChildSession(part: ToolPart, siblings: readonly ToolPart[], children: readonly Session[]): string | undefined {
  const { state } = part;
  if (state.status !== "running") return undefined;
  const { agent, description } = state.input;
  const claimed = new Set(siblings.filter((sibling) => isSubagentTool(normalizeToolName(sibling.tool))).map(reportedLink));
  const candidates = children.filter((session) => session.time.created >= state.time.start
    && (agent === undefined || session.agent === undefined || session.agent === agent) && !claimed.has(session.id));
  if (candidates.length === 1) return candidates[0].id;
  const titled = description === undefined ? [] : candidates.filter((session) => session.title === description);
  return titled.length === 1 ? titled[0].id : undefined;
}
