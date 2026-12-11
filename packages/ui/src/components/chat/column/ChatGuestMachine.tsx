import React from 'react';

import { useChatColumnDirectory } from '@/hooks/useEffectiveDirectory';
import { GuestMachine } from '@/lib/guests/GuestMachine';
import { nodeIdOfLocation } from '@/lib/locations/location';

export const ChatGuestMachine: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <GuestMachine nodeId={nodeIdOfLocation(useChatColumnDirectory())}>{children}</GuestMachine>
);
