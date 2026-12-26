import type { Agent } from "@/lib/opencode/model";

const isWordBoundaryChar = (char: string | null): boolean => {
  if (!char) {
    return true;
  }
  return /(\s|\(|\)|\[|\]|\{|\}|"|'|`|,|\.|;|:)/.test(char);
};

export const parseAgentMentions = (rawText: string, agents: Agent[]): string | undefined => {
  if (!rawText.includes("@")) return undefined;
  for (const agent of agents) {
    if (!agent.mode || agent.mode === "primary") continue;
    const escapedAgentName = agent.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`@${escapedAgentName}\\b`, "gi");
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(rawText)) !== null) {
      if (isWordBoundaryChar(match.index > 0 ? rawText[match.index - 1] : null)) return agent.name;
    }
  }
  return undefined;
};
