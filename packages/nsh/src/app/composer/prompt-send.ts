import type { PromptAttachment } from "openchamber-native";

import { opencodeClient, type SkillMentions, type SyntheticContextInput } from "@/lib/opencode/client";
import { filesForModel } from "@/sync/model-attachment-paths";
import { optimisticSend } from "@/sync/session-actions";

import { currentModel, filePart, pickedSelection, selectionAfterCreate, sendTarget, type ModelPair } from "./send-parts";

export type PromptSend = {
  runtimeKey: string;
  isCurrent: () => boolean;
  sessionId: string;
  directory: string | null;
  text: string;
  files: readonly PromptAttachment[];
  agent: string | null;
  model: string | null;
  variant: string | null;
  shownModel?: ModelPair | null;
  createdIn?: string;
  context?: SyntheticContextInput[];
  delivery?: "steer";
  agentMention?: string;
  skills?: SkillMentions;
  onContextAdmitted?: (id: string) => void;
  onMessageMinted?: (messageId: string) => void;
  onLeaving?: () => void | Promise<void>;
  ready?: Promise<void>;
};

export async function sendPrompt(input: PromptSend): Promise<void> {
  const selection = input.createdIn === undefined ? pickedSelection(input) : selectionAfterCreate(input, input.createdIn);
  const target = sendTarget(input.model, input.shownModel === undefined ? currentModel() : input.shownModel);
  const parts = input.files.map(filePart);
  const files = target ? await filesForModel(target, parts, input.directory, input.isCurrent) : parts;
  await optimisticSend({
    runtimeKey: input.runtimeKey,
    sessionId: input.sessionId,
    directory: input.directory,
    content: input.text,
    files,
    context: input.context,
    ready: input.ready,
    markBusy: false,
    steer: input.delivery === "steer",
    onOptimisticInsert: input.onMessageMinted,
    send: async (messageId, context, commitRevert) => {
      await opencodeClient.sendMessage({
        runtimeKey: input.runtimeKey,
        id: input.sessionId,
        directory: input.directory,
        messageId,
        providerID: target?.providerID ?? "",
        ...selection,
        text: input.text,
        files,
        agentMentions: input.agentMention ? [{ name: input.agentMention }] : undefined,
        skills: input.skills,
        delivery: input.delivery,
        context,
        commitRevert,
        onContextAdmitted: input.onContextAdmitted,
        beforeSend: input.onLeaving,
      });
    },
  });
}
