import type { PromptAttachment } from "openchamber-native";

import { opencodeClient, type SkillMentions, type SyntheticContextInput } from "@/lib/opencode/client";
import { filesForModel } from "@/sync/model-attachment-paths";
import { commitSessionRevert, findLiveSession } from "@/sync/session-actions";
import { parseLeadingSlash } from "@/sync/slash-invocation";
import { resolveSlashRoute } from "@/sync/slash-route";

import { currentModel, filePart, pickedSelection, selectionAfterCreate, sendTarget, type ModelPair } from "./send-parts";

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
  shownModel?: ModelPair | null;
  createdIn?: string;
  context?: SyntheticContextInput[];
  delivery?: "steer";
  skills?: SkillMentions;
  onContextAdmitted?: (id: string) => void;
  onLeaving?: () => void | Promise<void>;
  ready?: Promise<void>;
};

function assertCurrent(isCurrent: () => boolean) {
  if (!isCurrent()) throw new Error("Runtime changed before sending");
}

type SlashCommand = { name: string; argumentsText: string };

export async function readSlashRoute(text: string, directory: string | null) {
  const invocation = parseLeadingSlash(text);
  if (!invocation) return null;
  const route = await resolveSlashRoute(text, directory ?? undefined);
  if (route.kind === "command") return { kind: route.kind, command: { name: route.name, argumentsText: invocation.argumentsText } };
  if (route.kind === "skill") return { kind: route.kind, name: route.name, text: `/${route.name}${invocation.rest}` };
  return null;
}

/**
 * React's command route (routeMessage in sync/session-ui-store.ts): resolveSlashRoute decides
 * (`readSlashRoute`), the files go through filesForModel for the model that answers, and
 * opencodeClient.sendCommand sends through OpenCode's session.command.
 */
export async function sendSlashCommand(input: SlashCommandSend): Promise<void> {
  const selection = input.createdIn === undefined ? pickedSelection(input) : selectionAfterCreate(input, input.createdIn);
  const target = sendTarget(input.model, input.shownModel === undefined ? currentModel() : input.shownModel);
  const parts = input.files.map(filePart);
  const files = target ? await filesForModel(target, parts, input.directory, input.isCurrent) : parts;
  await input.ready;
  assertCurrent(input.isCurrent);
  const instruction = input.skills?.instructionFor(input.skills.names);
  const revertStaged = Boolean(findLiveSession(input.sessionId)?.revert);
  await opencodeClient.sendCommand({
    runtimeKey: input.runtimeKey,
    id: input.sessionId,
    command: input.command.name,
    arguments: input.command.argumentsText,
    files,
    ...selection,
    directory: input.directory,
    delivery: input.delivery,
    context: [...(input.context ?? []), ...(instruction ? [{ text: instruction }] : [])],
    commitRevert: revertStaged ? () => commitSessionRevert(input.sessionId, input.directory) : undefined,
    onContextAdmitted: input.onContextAdmitted,
    beforeSend: input.onLeaving,
  });
}
