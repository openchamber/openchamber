import React from 'react';
import type { SideChatRole } from '@/lib/messages/contextParts';

export type BtwForwardMessage = {
    role: SideChatRole;
    text: string;
};

export type BtwForwardToMain = {
    forward: (role: SideChatRole, text: string) => void;
};

export const BtwForwardContext = React.createContext<BtwForwardToMain | null>(null);

export const useBtwForward = (): BtwForwardToMain | null => React.useContext(BtwForwardContext);
