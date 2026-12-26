import React from 'react';

import { Icon } from '@/components/icon/Icon';
import type { FileContentSearchMatch } from '@/lib/api/types';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

import { FileContentMatchSummary } from './FileContentMatchSummary';
import { fileTreeRowStateClassName } from './fileTreeRow';
import { fileContentMatchKey, type FileContentSearchState } from './useFileContentSearch';

type Props = {
  state: FileContentSearchState;
  activeMatchKey: string | null;
  onOpen: (match: FileContentSearchMatch, options?: { pin?: boolean }) => void;
  onDragStart?: (event: React.DragEvent<HTMLButtonElement>, match: FileContentSearchMatch) => void;
  onDragEnd?: (event: React.DragEvent<HTMLButtonElement>, match: FileContentSearchMatch) => void;
};

const Note: React.FC<{ className?: string; children: React.ReactNode }> = ({ className, children }) => (
  <li className={cn('px-2 py-1 typography-meta text-muted-foreground', className)}>{children}</li>
);

const ErrorText: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="flex items-start gap-1.5 text-foreground">
    <Icon name="error-warning" className="mt-0.5 size-3.5 shrink-0 text-[var(--status-error)]" />
    <span className="min-w-0 break-words">{children}</span>
  </span>
);

export const FileContentSearchResults: React.FC<Props> = ({ state, activeMatchKey, onOpen, onDragStart, onDragEnd }) => {
  const { t } = useI18n();

  switch (state.status) {
    case 'idle':
      return null;
    case 'searching':
      return (
        <li className="flex items-center gap-1.5 px-2 py-1 typography-meta text-muted-foreground">
          <Icon name="loader-4" className="h-4 w-4 animate-spin" />
          {t('sidebarFilesTree.state.searching')}
        </li>
      );
    case 'unavailable':
      return <Note>{t('sidebarFilesTree.contentSearch.unavailable')}</Note>;
    case 'invalid-pattern':
      return (
        <Note className="flex flex-col gap-0.5">
          <ErrorText>{t('sidebarFilesTree.contentSearch.invalidPattern')}</ErrorText>
          <span className="font-mono typography-micro" dir="ltr">{state.message}</span>
        </Note>
      );
    case 'failed':
      return <Note><ErrorText>{t('sidebarFilesTree.contentSearch.failed', { message: state.message })}</ErrorText></Note>;
    case 'results':
      break;
  }

  if (state.matches.length === 0) {
    return state.stopped === 'deadline'
      ? <Note>{t('sidebarFilesTree.contentSearch.deadline')}</Note>
      : <Note>{t('sidebarFilesTree.contentSearch.empty')}</Note>;
  }

  return (
    <>
      {state.matches.map((match) => {
        const key = fileContentMatchKey(match);
        const isActive = activeMatchKey === key;
        return (
          <li key={key} data-file-tree-path={match.path}>
            <button
              type="button"
              onClick={() => onOpen(match)}
              onDoubleClick={() => onOpen(match, { pin: true })}
              draggable={Boolean(onDragStart)}
              onDragStart={onDragStart ? (event) => onDragStart(event, match) : undefined}
              onDragEnd={onDragEnd ? (event) => onDragEnd(event, match) : undefined}
              className={cn(
                'flex w-full rounded-md px-2 py-1 text-start transition-colors',
                fileTreeRowStateClassName(isActive)
              )}
              title={`${match.relativePath}:${match.line}`}
            >
              <FileContentMatchSummary match={match} />
            </button>
          </li>
        );
      })}
      {state.stopped === 'limit' ? (
        <Note>{t('sidebarFilesTree.contentSearch.limit', { count: state.matches.length })}</Note>
      ) : state.stopped === 'deadline' ? (
        <Note>{t('sidebarFilesTree.contentSearch.deadline')}</Note>
      ) : null}
    </>
  );
};
