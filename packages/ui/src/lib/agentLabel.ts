import type { I18nKey } from '@/lib/i18n';
import type { Agent } from '@/lib/opencode/model';

type Translate = (key: I18nKey) => string;

export function builtinAgentLabel(name: string, t: Translate): string | undefined {
    switch (name) {
        case 'build': return t('agents.builtin.build');
        case 'plan': return t('agents.builtin.plan');
        case 'general': return t('agents.builtin.general');
        case 'explore': return t('agents.builtin.explore');
    }
}

export function agentLabel(agent: Pick<Agent, 'name' | 'displayName'>, t: Translate): string {
    const displayName = agent.displayName?.trim();
    if (displayName && displayName.toLowerCase() !== agent.name) return displayName;
    return builtinAgentLabel(agent.name, t) ?? (displayName || agent.name.charAt(0).toUpperCase() + agent.name.slice(1));
}
