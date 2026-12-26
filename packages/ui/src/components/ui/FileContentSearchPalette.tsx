import React from 'react';

import { useChatSessionSelection } from '@/components/chat/chatColumnSession';
import { PRESSED_CLASS, ToolbarTooltipButton } from '@/components/ui/action-toolbar';
import { Button } from '@/components/ui/button';
import { Command, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { commandPaletteSurfaceClass } from '@/components/ui/command.styles';
import { GlassRedrawGuard } from '@/components/ui/glass-redraw-guard';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Icon } from '@/components/icon/Icon';
import { FileContentMatchSummary } from '@/components/views/files/FileContentMatchSummary';
import { openFileContentSearchMatch } from '@/components/views/files/openFileContentSearchMatch';
import { fileContentMatchKey, useFileContentSearch, type FileContentSearchState } from '@/components/views/files/useFileContentSearch';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { useLatestRef } from '@/hooks/useLatestRef';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import type { FileContentSearchMatch } from '@/lib/api/types';
import { useDeviceInfo } from '@/lib/device';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';

const renderNote = (children: React.ReactNode) => (
  <div className="px-4 py-2 typography-meta text-muted-foreground" role="status">{children}</div>
);

const activateOnEnter = (event: React.KeyboardEvent<HTMLButtonElement>, activate: () => void) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  event.stopPropagation();
  activate();
};

export const FileContentSearchPalette: React.FC = () => {
  const { t } = useI18n();
  const { isMobile } = useDeviceInfo();
  const open = useUIStore((state) => state.isFileContentSearchOpen);
  const setOpen = useUIStore((state) => state.setFileContentSearchOpen);
  const openContextFileAtLine = useUIStore((state) => state.openContextFileAtLine);
  const { files } = useRuntimeAPIs();
  const { sessionId: currentSessionId } = useChatSessionSelection();
  const hasActiveProject = useProjectsStore((state) => Boolean(state.getActiveProject()));
  const effectiveDirectory = useEffectiveDirectory() ?? '';
  const directory = currentSessionId || hasActiveProject ? effectiveDirectory : '';
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = React.useState('');
  const [regex, setRegex] = React.useState(false);
  const [includeHidden, setIncludeHidden] = React.useState(false);
  const [includeIgnored, setIncludeIgnored] = React.useState(false);
  const [lastResults, setLastResults] = React.useState<Extract<FileContentSearchState, { status: 'results' }> | null>(null);
  const setOpenAndReset = React.useCallback((next: boolean) => {
    if (!next) {
      setQuery('');
      setRegex(false);
      setIncludeHidden(false);
      setIncludeIgnored(false);
      setLastResults(null);
    }
    setOpen(next);
  }, [setOpen]);
  const debouncedQuery = useDebouncedValue(query, 200);
  const searchQuery = query === debouncedQuery ? debouncedQuery : '';
  const state = useFileContentSearch({
    searchContents: files.searchContents,
    directory,
    query: searchQuery,
    regex,
    includeHidden,
    respectGitignore: !includeIgnored,
    active: open && directory.length > 0,
  });

  const close = React.useCallback(() => setOpenAndReset(false), [setOpenAndReset]);
  const toggleRegex = () => {
    setRegex((value) => !value);
    inputRef.current?.focus();
  };
  const toggleHidden = () => {
    setIncludeHidden((value) => !value);
    inputRef.current?.focus();
  };
  const toggleIgnored = () => {
    setIncludeIgnored((value) => !value);
    inputRef.current?.focus();
  };
  const directoryRef = useLatestRef(directory);
  const handleOpen = React.useCallback(async (match: FileContentSearchMatch, matchDirectory: string) => {
    const isStillInScope = () => Boolean(matchDirectory) && directoryRef.current === matchDirectory;
    if (!isStillInScope()) return;
    const opened = await openFileContentSearchMatch({
      files,
      directory: matchDirectory,
      match,
      preview: true,
      openContextFileAtLine,
      isStillInScope,
    });
    if (!opened) return;
    close();
  }, [close, directoryRef, files, openContextFileAtLine]);

  const waitingForDebounce = open
    && directory.length > 0
    && query.trim().length > 0
    && query !== debouncedQuery
    && Boolean(files.searchContents);
  const busy = waitingForDebounce || state.status === 'searching';
  if (open && state.status === 'results' && lastResults !== state) setLastResults(state);
  const shownResults = state.status === 'results'
    ? state
    : busy && lastResults?.directory === directory
      ? lastResults
      : null;

  const renderSearchStatus = () => {
    if (!files.searchContents) return renderNote(t('sidebarFilesTree.contentSearch.unavailable'));
    if (state.status === 'unavailable') return renderNote(t('sidebarFilesTree.contentSearch.unavailable'));
    if (state.status === 'invalid-pattern') {
      return (
        <div className="flex flex-col gap-0.5 px-4 py-2 typography-meta" role="status">
          <span className="text-[var(--status-error)]">{t('sidebarFilesTree.contentSearch.invalidPattern')}</span>
          <span className="font-mono typography-micro" dir="ltr">{state.message}</span>
        </div>
      );
    }
    if (state.status === 'failed') {
      return (
        <div className="px-4 py-2 typography-meta text-[var(--status-error)]" role="status">
          {t('sidebarFilesTree.contentSearch.failed', { message: state.message })}
        </div>
      );
    }
    if (state.status === 'results' && state.matches.length === 0) {
      return renderNote(state.stopped === 'deadline'
        ? t('sidebarFilesTree.contentSearch.deadline')
        : t('sidebarFilesTree.contentSearch.empty'));
    }
    return null;
  };

  return (
    <Dialog open={open} onOpenChange={setOpenAndReset}>
      <DialogHeader className="sr-only">
        <DialogTitle>{t('fileContentSearchPalette.title')}</DialogTitle>
        <DialogDescription>{t('fileContentSearchPalette.description')}</DialogDescription>
      </DialogHeader>
      <DialogContent
        className={cn(commandPaletteSurfaceClass, 'gap-0 overflow-hidden p-0 max-w-[min(720px,calc(100vw-2rem))]')}
        layerClassName="items-start pt-[12vh]"
        showCloseButton={false}
      >
        <Command loop shouldFilter={false}>
          <CommandInput
            ref={inputRef}
            value={query}
            onValueChange={setQuery}
            placeholder={t('sidebarFilesTree.search.contentsPlaceholder')}
            leading={busy ? (
              <span role="status" aria-label={t('sidebarFilesTree.state.searching')}>
                <Icon name="loader-4" className="size-4 shrink-0 animate-spin opacity-50" />
              </span>
            ) : undefined}
            trailing={(
              <span className="flex items-center gap-0.5">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="xs"
                      aria-label={t('sidebarFilesTree.search.regexTitle')}
                      aria-pressed={regex}
                      onClick={toggleRegex}
                      onKeyDown={(event) => activateOnEnter(event, toggleRegex)}
                      className={cn(
                        'w-6 px-0 font-mono typography-meta',
                        regex ? PRESSED_CLASS : 'text-muted-foreground hover:bg-transparent hover:text-foreground'
                      )}
                    >
                      .*
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" sideOffset={6}>
                    {t(regex ? 'contextTooltips.files.searchPlainText' : 'sidebarFilesTree.search.regexTitle')}
                  </TooltipContent>
                </Tooltip>
                <ToolbarTooltipButton
                  label={t('fileContentSearchPalette.hiddenFiles')}
                  icon="eye-off"
                  pressed={includeHidden}
                  onClick={toggleHidden}
                  onKeyDown={(event) => activateOnEnter(event, toggleHidden)}
                />
                <ToolbarTooltipButton
                  label={t('fileContentSearchPalette.ignoredFiles')}
                  icon="file-forbid"
                  pressed={includeIgnored}
                  onClick={toggleIgnored}
                  onKeyDown={(event) => activateOnEnter(event, toggleIgnored)}
                />
              </span>
            )}
          />
          <div className="h-[min(440px,60vh)] min-h-0">
            <CommandList>
              {shownResults ? shownResults.matches.map((match) => (
                <CommandItem
                  key={fileContentMatchKey(match)}
                  value={fileContentMatchKey(match)}
                  onSelect={() => { void handleOpen(match, shownResults.directory); }}
                  className="items-start"
                >
                  <FileContentMatchSummary match={match} />
                </CommandItem>
              )) : null}
              {renderSearchStatus()}
              {state.status === 'results' && state.matches.length > 0 && state.stopped === 'limit' ? renderNote(t('sidebarFilesTree.contentSearch.limit', { count: state.matches.length })) : null}
              {state.status === 'results' && state.matches.length > 0 && state.stopped === 'deadline' ? renderNote(t('sidebarFilesTree.contentSearch.deadline')) : null}
            </CommandList>
          </div>
          {isMobile ? null : (
            <div className="flex items-center justify-end gap-4 border-t border-border px-3 py-1.5 typography-micro text-muted-foreground">
              <span className="flex items-center gap-4" aria-hidden="true">
                <span><kbd className="font-sans">↑↓</kbd> {t('commandPalette.footer.navigate')}</span>
                <span><kbd className="font-sans">↵</kbd> {t('commandPalette.footer.open')}</span>
                <span><kbd className="font-sans">esc</kbd> {t('commandPalette.footer.close')}</span>
              </span>
            </div>
          )}
        </Command>
        <GlassRedrawGuard />
      </DialogContent>
    </Dialog>
  );
};
