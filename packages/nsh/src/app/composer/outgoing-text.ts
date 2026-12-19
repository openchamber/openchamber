import { collectInlineSkillMentions } from "@/components/chat/composer/input/composerMentionTokens";
import { isMentionDismissed } from "@/components/chat/composer/language/mentions";
import { parseAgentMentions } from "@/lib/messages/agentMentions";
import { withoutShareLinkKeys } from "@/lib/received-pages/link";
import { useConfigStore } from "@/stores/useConfigStore";
import { selectAvailableSkillsForDirectory, useSkillsStore } from "@/stores/useSkillsStore";
import { useSnippetsStore } from "@/stores/useSnippetsStore";

export type OutgoingAgents = ReturnType<typeof useConfigStore.getState>["agents"];
export type OutgoingText = { text: string; agentMention?: string; skills: string[] };

async function skillsIn(text: string, directory: string | null): Promise<string[]> {
  if (!/\$\S/.test(text)) return [];
  const known = () => new Set(selectAvailableSkillsForDirectory(useSkillsStore.getState(), directory).map((skill) => skill.name));
  if (known().size === 0) await useSkillsStore.getState().loadSkills(directory).catch(() => false);
  return collectInlineSkillMentions(text, known());
}

export async function readOutgoingText(raw: string, confirmedMentions: Iterable<string>, directory: string | null, known: OutgoingAgents): Promise<OutgoingText> {
  const dismissed = new Set(confirmedMentions);
  const agents = known.filter((agent) => !isMentionDismissed(agent.name.toLowerCase(), dismissed));
  const { sanitizedText, mention } = parseAgentMentions(withoutShareLinkKeys(raw.replace(/^\n+|\n+$/g, "")), agents);
  const skills = await skillsIn(sanitizedText, directory);
  const text = await useSnippetsStore.getState().expandText(sanitizedText).catch((error: Error) => {
    console.warn("[composer] snippets were not expanded", error);
    return sanitizedText;
  });
  return { text, agentMention: mention?.name, skills };
}
