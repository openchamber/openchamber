import { createContext, useContext } from 'react';

export const MenuDisabledReason = createContext<string | null>(null);
export const useMenuDisabledReason = () => useContext(MenuDisabledReason);
