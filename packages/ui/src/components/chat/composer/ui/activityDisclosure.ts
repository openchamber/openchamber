import React from 'react';
import type { RegisterActivity } from './SessionActivity';

export const Registry = React.createContext<RegisterActivity | null>(null);
export const ReplyHost = React.createContext<HTMLDivElement | null>(null);
export const useSessionActivity = () => React.useContext(Registry) !== null;

export const ActivityDisclosure = React.createContext<{
    open: boolean;
    expanded: boolean;
    toggle: () => void;
    reveal: () => void;
} | null>(null);
