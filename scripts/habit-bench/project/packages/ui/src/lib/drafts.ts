const keyOf = (sessionId: string) => `draft:${sessionId}`;

export const readDraft = (sessionId: string): string => localStorage.getItem(keyOf(sessionId)) ?? '';
export const saveDraft = (sessionId: string, text: string): void => localStorage.setItem(keyOf(sessionId), text);
export const removeDraft = (sessionId: string): void => localStorage.removeItem(keyOf(sessionId));
