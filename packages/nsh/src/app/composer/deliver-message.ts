import type { PromptAttachment } from "openchamber-native";

import { contextItems, type ComposerContext } from "./composer-context";
import { sendPrompt } from "./prompt-send";
import { readSlashCommand, sendSlashCommand } from "./slash-command-send";
import type { TrackedSend } from "./unconfirmed-sends";

export async function deliverMessage(send: {
  context: ComposerContext;
  isCurrent: () => boolean;
  assertRuntime: () => void;
  sessionId: string;
  directory: string | null;
  text: string;
  files: PromptAttachment[];
  picks: { agent: string | null; model: string | null; variant: string | null };
  synthetic: readonly string[] | null;
  unconfirmed: TrackedSend | null;
}): Promise<void> {
  const { context, isCurrent, assertRuntime, sessionId, directory, text, files, picks, synthetic, unconfirmed } = send;
  const command = await readSlashCommand(text, directory);
  assertRuntime();
  const items = [...await contextItems(context), ...(synthetic ?? []).map((note) => ({ text: note }))];
  assertRuntime();
  const route = {
    runtimeKey: context.runtimeKey, isCurrent, sessionId, directory, files, agent: picks.agent, model: picks.model, variant: picks.variant,
    context: items, onContextAdmitted: context.delivered, onLeaving: unconfirmed?.progress.requestLeaving,
  };
  if (command) await sendSlashCommand({ ...route, command });
  else await sendPrompt({ ...route, text, onMessageMinted: unconfirmed?.progress.messageMinted });
}
