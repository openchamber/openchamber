import type { I18nKey } from '@/lib/i18n';
import type { Agent } from '@/lib/opencode/model';

export type Translate = (key: I18nKey) => string;

const BUILTIN_AGENT_KEYS = {
    build: 'agents.builtin.build',
    plan: 'agents.builtin.plan',
    general: 'agents.builtin.general',
    explore: 'agents.builtin.explore',
} as const satisfies Record<string, I18nKey>;

export const isBuiltinAgentName = (name: string): name is keyof typeof BUILTIN_AGENT_KEYS =>
    Object.hasOwn(BUILTIN_AGENT_KEYS, name);

function builtinAgentLabel(name: string, t: Translate): string | undefined {
    if (!isBuiltinAgentName(name)) return undefined;
    return t(BUILTIN_AGENT_KEYS[name]);
}

export function agentLabel(agent: Pick<Agent, 'name' | 'displayName' | 'native'>, t: Translate): string {
    const displayName = agent.displayName?.trim();
    if (displayName && displayName.toLowerCase() !== agent.name) return displayName;
    const builtinLabel = agent.native === true ? builtinAgentLabel(agent.name, t) : undefined;
    return builtinLabel ?? (displayName || agent.name.charAt(0).toUpperCase() + agent.name.slice(1));
}

export function agentLabelById(
    agents: readonly Pick<Agent, 'name' | 'displayName' | 'native'>[],
    name: string,
    t: Translate,
): string {
    const agent = agents.find((entry) => entry.name === name);
    if (agent) return agentLabel(agent, t);
    const translated = agents.length === 0 ? builtinAgentLabel(name, t) : undefined;
    return translated && translated.toLowerCase() !== name ? translated : name;
}
