import type { PromptAttachment } from "openchamber-native";

import { queuedContextToParts } from "@/components/chat/composer/submit/buildOutgoingMessage";
import type { SyntheticContextInput } from "@/lib/opencode/client";
import { buildSkillMentionInstruction } from "@/lib/skillMentionInstruction";
import type { QueuedMessage } from "@/stores/messageQueueStore";
import type { SyntheticContextPart } from "@/sync/input-store";

import { contextItems, type ComposerContext } from "./composer-context";
import { readOutgoingText, type OutgoingAgents } from "./outgoing-text";
import { promptCommandOf, renderPromptCommand } from "./prompt-commands";
import { sendPrompt } from "./prompt-send";
import { promptFile } from "./queued-files";
import type { ModelPair, SendPicks, ShownModel } from "./send-parts";
import { readSlashRoute, sendSlashCommand } from "./slash-command-send";
import type { TrackedSend } from "./unconfirmed-sends";

export async function deliverMessage(send: {
  context: ComposerContext;
  isCurrent: () => boolean;
  assertRuntime: () => void;
  sessionId: string;
  directory: string | null;
  text: string;
  confirmedMentions?: readonly string[];
  files: PromptAttachment[];
  queued?: readonly QueuedMessage[];
  picks: SendPicks;
  agents: OutgoingAgents;
  shownModel: ModelPair | null;
  fallback?: ShownModel | null;
  createdIn?: string;
  synthetic: readonly Pick<SyntheticContextPart, "id" | "text">[];
  delivery?: "steer";
  unconfirmed: TrackedSend | null;
  onLeaving?: () => void | Promise<void>;
  ready?: Promise<void>;
}): Promise<"command" | "prompt"> {
  const { context, isCurrent, assertRuntime, sessionId, directory, picks, synthetic, unconfirmed, delivery, queued = [] } = send;
  const typed = await readOutgoingText(send.text, send.confirmedMentions ?? [], directory, send.agents);
  assertRuntime();
  const command = promptCommandOf(send.text, send.createdIn === undefined);
  const rendered = command ? await renderPromptCommand(command, directory, send.createdIn === undefined ? sessionId : null) : null;
  assertRuntime();
  const text = [...queued.map((item) => item.text), rendered?.text ?? typed.text].filter((part) => part.trim()).join("\n\n");
  const slash = rendered ? null : await readSlashRoute(text, directory);
  assertRuntime();
  const skill = slash?.kind === "skill" ? slash : null;
  const names = [...new Set([...(skill ? [skill.name] : []), ...queued.flatMap((item) => item.skills ?? []), ...typed.skills])];
  const skills = names.length > 0 ? { names, instructionFor: buildSkillMentionInstruction } : undefined;
  const items: SyntheticContextInput[] = [
    ...queued.flatMap((item) => queuedContextToParts(item.context ?? [])).map(({ id, text: note, metadata }) => ({ id, text: note, metadata })),
    ...await contextItems(context),
    ...synthetic.map(({ id, text: note }) => ({ id, text: note })),
    ...(rendered?.instructions ?? []),
  ];
  assertRuntime();
  const files = [...queued.flatMap((item) => (item.attachments ?? []).map(promptFile)), ...send.files];
  const route = {
    runtimeKey: context.runtimeKey, isCurrent, sessionId, directory, files, agent: picks.agent, model: picks.model, variant: picks.variant, shownModel: send.shownModel, fallback: send.fallback, createdIn: send.createdIn,
    context: items, delivery, skills, onContextAdmitted: context.delivered, onLeaving: send.onLeaving ?? unconfirmed?.progress.requestLeaving, ready: send.ready,
  };
  if (slash?.kind === "command") {
    await sendSlashCommand({ ...route, command: slash.command });
    return "command";
  }
  const agentMention = queued.find((item) => item.agentMention)?.agentMention ?? typed.agentMention;
  await sendPrompt({ ...route, text: skill?.text ?? text, agentMention, onMessageMinted: unconfirmed?.progress.messageMinted });
  return "prompt";
}
