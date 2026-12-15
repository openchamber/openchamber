import React from 'react';

import { useGuestsOn, type MachineGuest } from './machine-store.ts';

export const GuestMachineContext = React.createContext<string | null>(null);

export const useGuestsHere = (): readonly MachineGuest[] => useGuestsOn(React.useContext(GuestMachineContext));

type ChatGuestScope = {
  nodeId: string | null;
  sessionId: string | null;
  directory: string | null;
  paths: readonly string[];
};

export const ChatGuestScopeContext = React.createContext<ChatGuestScope | null>(null);

export const useChatGuestScope = (): ChatGuestScope | null => React.useContext(ChatGuestScopeContext);
