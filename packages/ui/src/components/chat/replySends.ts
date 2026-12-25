import { create } from 'zustand';

export const useReplySends = create<{ sessionIds: ReadonlySet<string> }>(() => ({ sessionIds: new Set() }));

export const beginReplySend = (sessionId: string): boolean => {
  const { sessionIds } = useReplySends.getState();
  if (sessionIds.has(sessionId)) return false;
  useReplySends.setState({ sessionIds: new Set([...sessionIds, sessionId]) });
  return true;
};

export const endReplySend = (sessionId: string): void => {
  useReplySends.setState(({ sessionIds }) => ({ sessionIds: new Set([...sessionIds].filter((id) => id !== sessionId)) }));
};
