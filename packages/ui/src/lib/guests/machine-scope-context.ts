import React from 'react';

import { useGuestsOn, type MachineGuest } from './machine-store.ts';

export const GuestMachineContext = React.createContext<string | null>(null);

export const useGuestsHere = (): readonly MachineGuest[] => useGuestsOn(React.useContext(GuestMachineContext));
