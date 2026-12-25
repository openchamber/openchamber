import React from 'react';

export type TranscriptUpkeep = { readonly revision: number; readonly onApplied: (revision: number, complete: boolean) => void };

export const TranscriptUpkeepContext = React.createContext<TranscriptUpkeep | null>(null);
