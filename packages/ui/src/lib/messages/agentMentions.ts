import { scanMentions } from '@/components/chat/composer/language/mentions';
import type { Agent, AgentMention, Part } from '@/lib/opencode/model';

export function agentMentionsOf(parts: Part[]): AgentMention[] | undefined {
    const agents = parts.filter((part) => part.type === 'agent');
    return agents.length ? agents : undefined;
}

export function agentMentionRanges(text: string, agents: readonly AgentMention[] | undefined) {
    if (!agents?.length || !text.includes('@')) return [];
    const positions = new Map<number, AgentMention>();
    const legacy = new Map<string, string>();
    for (const agent of agents) {
        if (!agent.name) continue;
        if (agent.source) positions.set(agent.source.start, agent);
        else legacy.set(agent.name.toLowerCase(), agent.name);
    }
    return scanMentions(text).flatMap(({ start, end, name }) => {
        const agent = positions.get(start);
        const token = text.slice(start, end);
        const target = agent?.source?.value === token && agent.source.end === end ? agent.name : legacy.get(name.toLowerCase());
        return target ? [{ name: target, token, start, end }] : [];
    });
}

export function parseAgentMentions(text: string, agents: readonly Pick<Agent, 'name' | 'mode'>[]): AgentMention[] {
    if (!text.includes('@')) return [];
    const names = new Map<string, string>();
    for (const agent of agents) {
        if (agent.mode && agent.mode !== 'primary') names.set(agent.name.toLowerCase(), agent.name);
    }
    const mentions: AgentMention[] = [];
    for (const { start, end, name } of scanMentions(text)) {
        const canonical = names.get(name.toLowerCase());
        if (canonical) mentions.push({ name: canonical, source: { start, end, value: text.slice(start, end) } });
    }
    return mentions;
}

export function alignAgentMentions(
    original: string,
    text: string,
    mentions: AgentMention[],
    unmatched: 'omit' | 'keep-name' = 'omit',
): AgentMention[] {
    if (!mentions.length || original === text) return mentions;
    let prefix = 0;
    const limit = Math.min(original.length, text.length);
    while (prefix < limit && original[prefix] === text[prefix]) prefix++;
    let suffix = 0;
    while (suffix < limit - prefix && original.at(-1 - suffix) === text.at(-1 - suffix)) suffix++;

    const positions = new Map<string, number[]>();
    for (const { start, end } of scanMentions(text).reverse()) {
        if (end <= prefix || start >= text.length - suffix) continue;
        const value = text.slice(start, end);
        const offsets = positions.get(value) ?? [];
        offsets.push(start);
        positions.set(value, offsets);
    }
    const adjusted: AgentMention[] = [];
    for (const mention of mentions) {
        const { name, source } = mention;
        if (!source || source.end <= prefix) {
            adjusted.push(mention);
            continue;
        }
        const start = source.start >= original.length - suffix
            ? source.start + text.length - original.length
            : positions.get(source.value)?.pop();
        if (start !== undefined) adjusted.push({ name, source: { value: source.value, start, end: start + source.value.length } });
        else if (unmatched === 'keep-name') adjusted.push({ name });
    }
    return adjusted;
}
