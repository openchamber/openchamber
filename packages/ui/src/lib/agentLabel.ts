import type { Agent } from '@/lib/opencode/model';

const BUILTIN_AGENT_NAMES = new Set(['build', 'plan', 'general', 'explore']);

const capitalize = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

export const isBuiltinAgentName = (name: string): boolean => BUILTIN_AGENT_NAMES.has(name);

export function agentLabel(agent: Pick<Agent, 'name' | 'displayName' | 'native'>): string {
    const displayName = agent.displayName?.trim();
    if (displayName && displayName.toLowerCase() !== agent.name) return displayName;
    if (agent.native === true && isBuiltinAgentName(agent.name)) return capitalize(agent.name);
    return displayName || capitalize(agent.name);
}

export function agentLabelById(
    agents: readonly Pick<Agent, 'name' | 'displayName' | 'native'>[],
    name: string,
): string {
    const agent = agents.find((entry) => entry.name === name);
    return agent ? agentLabel(agent) : name;
}
