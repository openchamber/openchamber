type AgentStatus = { readonly basis: string; readonly text: string | undefined };

const MAX_SESSIONS = 100;
const statusBySession = new Map<string, AgentStatus>();

export const readAgentStatus = (sessionId: string | null, basis: string): string | undefined => {
    const known = sessionId ? statusBySession.get(sessionId) : undefined;
    return known?.basis === basis ? known.text : undefined;
};

export const rememberAgentStatus = (sessionId: string, basis: string, text: string | undefined): void => {
    statusBySession.delete(sessionId);
    statusBySession.set(sessionId, { basis, text });
    if (statusBySession.size <= MAX_SESSIONS) return;
    const oldest = statusBySession.keys().next().value;
    if (oldest !== undefined) statusBySession.delete(oldest);
};
