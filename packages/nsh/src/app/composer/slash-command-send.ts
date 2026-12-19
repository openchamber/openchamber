import type { PromptAttachment } from "openchamber-native";

import { opencodeClient, type SyntheticContextInput } from "@/lib/opencode/client";
import { filesForModel } from "@/sync/model-attachment-paths";
import { commitSessionRevert, findLiveSession } from "@/sync/session-actions";
import { parseLeadingSlash } from "@/sync/slash-invocation";
import { resolveSlashRoute } from "@/sync/slash-route";

import { filePart, sendTarget, splitModel } from "./send-parts";

type SlashCommandSend = {
  runtimeKey: string;
  isCurrent: () => boolean;
  sessionId: string;
  directory: string | null;
  command: SlashCommand;
  files: readonly PromptAttachment[];
  agent: string | null;
  model: string | null;
  variant: string | null;
  context?: SyntheticContextInput[];
  onContextAdmitted?: (id: string) => void;
  onLeaving?: () => void | Promise<void>;
};

function assertCurrent(isCurrent: () => boolean) {
  if (!isCurrent()) throw new Error("Runtime changed before sending");
}

export type SlashCommand = { name: string; argumentsText: string };

export async function readSlashCommand(text: string, directory: string | null): Promise<SlashCommand | null> {
  const invocation = parseLeadingSlash(text);
  if (!invocation) return null;
  const route = await resolveSlashRoute(text, directory ?? undefined);
  return route.kind === "command" ? { name: route.name, argumentsText: invocation.argumentsText } : null;
}

/**
 * React's command route (routeMessage in sync/session-ui-store.ts): resolveSlashRoute decides
 * (`readSlashCommand`), the files go through filesForModel for the model that answers, and
 * opencodeClient.sendCommand sends through OpenCode's session.command.
 */
export async function sendSlashCommand(input: SlashCommandSend): Promise<void> {
  const picked = splitModel(input.model);
  const target = sendTarget(input.model);
  const parts = input.files.map(filePart);
  const files = target ? await filesForModel(target, parts, input.directory, input.isCurrent) : parts;
  assertCurrent(input.isCurrent);
  const revertStaged = Boolean(findLiveSession(input.sessionId)?.revert);
  await opencodeClient.sendCommand({
    runtimeKey: input.runtimeKey,
    id: input.sessionId,
    command: input.command.name,
    arguments: input.command.argumentsText,
    files,
    model: picked ? { providerID: picked.providerID, id: picked.modelID, variant: input.variant } : undefined,
    agent: input.agent ?? undefined,
    directory: input.directory,
    context: input.context,
    commitRevert: revertStaged ? () => commitSessionRevert(input.sessionId, input.directory) : undefined,
    onContextAdmitted: input.onContextAdmitted,
    beforeSend: input.onLeaving,
  });
}
