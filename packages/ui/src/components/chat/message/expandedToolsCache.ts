const EXPANDED_TOOLS_CACHE_MAX = 4000;
const expandedToolsStateCache = new Map<string, Set<string>>();

export const readExpandedToolsCache = (messageId: string): Set<string> =>
    new Set(expandedToolsStateCache.get(messageId));

export const isToolExpandedInCache = (messageId: string, toolId: string): boolean =>
    expandedToolsStateCache.get(messageId)?.has(toolId) ?? false;

export const writeExpandedToolsCache = (messageId: string, value: Set<string>): void => {
    if (expandedToolsStateCache.size >= EXPANDED_TOOLS_CACHE_MAX && !expandedToolsStateCache.has(messageId)) {
        const oldest = expandedToolsStateCache.keys().next().value;
        if (oldest !== undefined) expandedToolsStateCache.delete(oldest);
    }
    expandedToolsStateCache.set(messageId, new Set(value));
};
