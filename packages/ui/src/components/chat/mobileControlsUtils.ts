import type { Agent } from '@/lib/opencode/model';
import { agentLabel, agentLabelById } from '@/lib/agentLabel';
import { getProviderModelDisplayName, type DisplayProvider } from '@/lib/modelDisplay';

type Translate = (key: 'chat.modelControls.selectAgent') => string;

export type MobileControlsPanel = 'model' | 'agent' | 'variant' | null;

type CyclableAgent = Pick<Agent, 'name' | 'mode'>;

export const isPrimaryMode = (mode?: string) => mode === 'primary' || mode === 'all' || mode === undefined || mode === null;

const getCyclablePrimaryAgents = (agents: readonly CyclableAgent[]) => agents.filter((agent) => isPrimaryMode(agent.mode));

export const getCycledPrimaryAgentName = (
    agents: readonly CyclableAgent[],
    currentAgentName: string | undefined,
    direction: 1 | -1 = 1,
    favoriteAgentNames: readonly string[] = [],
) => {
    const primaryAgents = getCyclablePrimaryAgents(agents);
    const favorites = primaryAgents.filter((agent) => favoriteAgentNames.includes(agent.name));
    if (favorites.length > 0) {
        const index = favorites.findIndex((agent) => agent.name === currentAgentName);
        if (index < 0) return (direction === 1 ? favorites[0] : favorites[favorites.length - 1]).name;
        if (favorites.length === 1) return null;
        return favorites[(index + direction + favorites.length) % favorites.length].name;
    }
    if (primaryAgents.length <= 1) {
        return null;
    }

    const currentIndex = primaryAgents.findIndex((agent) => agent.name === currentAgentName);
    const safeCurrentIndex = currentIndex >= 0 ? currentIndex : 0;
    const nextIndex = (safeCurrentIndex + direction + primaryAgents.length) % primaryAgents.length;
    return primaryAgents[nextIndex]?.name ?? null;
};

const capitalizeLabel = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

export const getAgentDisplayName = (agents: Agent[], agentName: string | undefined, t: Translate) => {
    if (agentName) {
        return agentLabelById(agents, agentName);
    }

    const primaryAgents = agents.filter((agent) => isPrimaryMode(agent.mode));
    const buildAgent = primaryAgents.find((agent) => agent.name === 'build');
    const fallbackAgent = buildAgent || primaryAgents[0] || agents[0];
    return fallbackAgent ? agentLabel(fallbackAgent) : t('chat.modelControls.selectAgent');
};

export const getModelDisplayName = (
    provider: DisplayProvider,
    modelId: string | undefined,
    fallbackLabel = '',
) => {
    return getProviderModelDisplayName(provider, modelId, { fallbackLabel });
};

const EFFORT_TONE_CLASS = {
    default: 'text-muted-foreground',
    info: 'text-[color-mix(in_oklab,var(--status-info-text)_78%,var(--surface-muted-foreground))]',
    warning: 'text-[color-mix(in_oklab,var(--status-warning-text)_78%,var(--surface-muted-foreground))]',
    error: 'text-[color-mix(in_oklab,var(--status-error-text)_78%,var(--surface-muted-foreground))]',
} as const;

type EffortTone = keyof typeof EFFORT_TONE_CLASS;

export const getEffortTone = (variant?: string): EffortTone => {
    const name = variant?.trim().toLowerCase();
    if (!name || name === 'default') return 'default';
    if (name === 'medium' || name === 'high') return 'warning';
    if (name === 'xhigh' || name === 'max') return 'error';
    return 'info';
};

export const getEffortToneClass = (variant?: string) => EFFORT_TONE_CLASS[getEffortTone(variant)];

export const shownEffortLabel = (variant?: string | null): string => {
    const name = variant?.trim() || 'default';
    return name[0].toLowerCase() + name.slice(1);
};

export const formatEffortLabel = (variant?: string) => {
    if (!variant || variant.trim().length === 0) {
        return 'Default';
    }
    const trimmed = variant.trim();
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
        return trimmed;
    }
    return capitalizeLabel(trimmed);
};
