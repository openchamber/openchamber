import React from 'react';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useSessionDraftsStore, type SessionDraft } from '@/stores/useSessionDraftsStore';

const NO_DRAFTS: readonly SessionDraft[] = [];

const isSamePlacement = (left: readonly SessionDraft[], right: readonly SessionDraft[]): boolean => (
  left.length === right.length && left.every((draft, index) => {
    const other = right[index];
    return other !== undefined && draft.id === other.id && draft.directory === other.directory && draft.projectId === other.projectId;
  })
);

export const createDraftOrderSelector = () => {
  let shown = NO_DRAFTS;
  return (state: { drafts: readonly SessionDraft[]; runtimeKey: string | null }): readonly SessionDraft[] => {
    const drafts = state.runtimeKey === getRuntimeKey() ? state.drafts : NO_DRAFTS;
    const ordered = [...drafts].sort((left, right) => right.updatedAt - left.updatedAt);
    if (!isSamePlacement(shown, ordered)) shown = ordered;
    return shown;
  };
};

export const useDraftsInSidebarOrder = (): readonly SessionDraft[] => {
  const [select] = React.useState(createDraftOrderSelector);
  return useSessionDraftsStore(select);
};
