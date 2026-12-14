import type { PromptAttachment } from "openchamber-native";

import { opencodeClient } from "@/lib/opencode/client";
import { useConfigStore } from "@/stores/useConfigStore";
import { filesForModel } from "@/sync/model-attachment-paths";
import { parseLeadingSlash } from "@/sync/slash-invocation";
import { resolveSlashRoute } from "@/sync/slash-route";

type SlashCommandSend = {
  runtimeKey: string;
  isCurrent: () => boolean;
  sessionId: string;
  directory: string | null;
  text: string;
  files: readonly PromptAttachment[];
  agent: string | null;
  model: string | null;
  variant: string | null;
  synthetic?: readonly string[] | null;
};

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x2000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x2000));
  }
  return btoa(binary);
}

function filePart(file: PromptAttachment) {
  return {
    type: "file" as const,
    mime: file.mime,
    filename: file.filename,
    url: file.restoredUrl ?? `data:${file.mime};base64,${toBase64(file.bytes)}`,
  };
}

function splitModel(model: string | null): { providerID: string; modelID: string } | null {
  const slash = model?.indexOf("/") ?? -1;
  return model && slash > 0 ? { providerID: model.slice(0, slash), modelID: model.slice(slash + 1) } : null;
}

function shownModel(): { providerID: string; modelID: string } | null {
  const { currentProviderId, currentModelId } = useConfigStore.getState();
  return currentProviderId && currentModelId ? { providerID: currentProviderId, modelID: currentModelId } : null;
}

function assertCurrent(isCurrent: () => boolean) {
  if (!isCurrent()) throw new Error("Runtime changed before sending");
}

/**
 * React's command route (routeMessage in sync/session-ui-store.ts): resolveSlashRoute decides, the
 * files go through filesForModel for the model that answers, and opencodeClient.sendCommand sends
 * through OpenCode's session.command. False when the text is not a command, so the caller sends it
 * as a prompt.
 */
export async function sendSlashCommand(input: SlashCommandSend): Promise<boolean> {
  const invocation = parseLeadingSlash(input.text);
  if (!invocation) return false;
  const route = await resolveSlashRoute(input.text, input.directory ?? undefined);
  assertCurrent(input.isCurrent);
  if (route.kind !== "command") return false;
  const picked = splitModel(input.model);
  const target = picked ?? shownModel();
  const parts = input.files.map(filePart);
  const files = target ? await filesForModel(target, parts, input.directory, input.isCurrent) : parts;
  assertCurrent(input.isCurrent);
  await opencodeClient.sendCommand({
    runtimeKey: input.runtimeKey,
    id: input.sessionId,
    command: route.name,
    arguments: invocation.argumentsText,
    files,
    model: picked ? { providerID: picked.providerID, id: picked.modelID, variant: input.variant } : undefined,
    agent: input.agent ?? undefined,
    directory: input.directory,
    context: input.synthetic?.map((text) => ({ text })),
  });
  return true;
}
