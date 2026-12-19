import type { PromptAttachment } from "openchamber-native";

import { opencodeClient, type SkillMentions, type SyntheticContextInput } from "@/lib/opencode/client";
import { filesForModel } from "@/sync/model-attachment-paths";
import { optimisticSend } from "@/sync/session-actions";

import { filePart, sendTarget, splitModel } from "./send-parts";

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
  context?: SyntheticContextInput[];
  delivery?: "steer";
  agentMention?: string;
  skills?: SkillMentions;
  onContextAdmitted?: (id: string) => void;
  onMessageMinted?: (messageId: string) => void;
  onLeaving?: () => void | Promise<void>;
};

export async function sendPrompt(input: PromptSend): Promise<void> {
  const picked = splitModel(input.model);
  const target = sendTarget(input.model);
  const parts = input.files.map(filePart);
  const files = target ? await filesForModel(target, parts, input.directory, input.isCurrent) : parts;
  await optimisticSend({
    runtimeKey: input.runtimeKey,
    sessionId: input.sessionId,
    directory: input.directory,
    content: input.text,
    files,
    context: input.context,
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
        model: picked ? { providerID: picked.providerID, id: picked.modelID, variant: input.variant } : undefined,
        agent: input.agent ?? undefined,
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
