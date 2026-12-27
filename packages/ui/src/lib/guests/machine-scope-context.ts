import React from 'react';

import { useGuestsOn, type MachineGuest } from './machine-store.ts';

export const GuestMachineContext = React.createContext<string | null>(null);

export const useGuestsHere = (): readonly MachineGuest[] => useGuestsOn(React.useContext(GuestMachineContext));

export type ChatGuestScope = {
  nodeId: string | null;
  sessionId: string | null;
  directory: string | null;
  paths: readonly string[];
  workDraftId?: string | null;
  columnKey?: symbol;
};

const liveColumns = new Map<symbol, ChatGuestScope>();

export const publishChatGuestScope = (key: symbol, scope: Omit<ChatGuestScope, 'columnKey'>): ChatGuestScope => {
  const next = { ...scope, columnKey: key };
  liveColumns.set(key, next);
  return next;
};

export const removeChatGuestScope = (key: symbol): void => {
  liveColumns.delete(key);
};

export const chatGuestScopeIsCurrent = (scope: ChatGuestScope): boolean => {
  if (!scope.columnKey) return true;
  const live = liveColumns.get(scope.columnKey);
  return Boolean(live && live.nodeId === scope.nodeId && live.sessionId === scope.sessionId
    && live.directory === scope.directory && (live.workDraftId ?? null) === (scope.workDraftId ?? null));
};

export const ChatGuestScopeContext = React.createContext<ChatGuestScope | null>(null);

export const useChatGuestScope = (): ChatGuestScope | null => React.useContext(ChatGuestScopeContext);
