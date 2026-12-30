import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import type { Session } from '@/lib/opencode/model';
import { cn } from '@/lib/utils';
import { useMultiRunTitle } from '@/lib/multirun/useMultiRuns';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useUIStore } from '@/stores/useUIStore';
import { useGitStore, useIsGitRepo } from '@/stores/useGitStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useSessionSelector } from '@/sync/sync-context';


import { MobileSessionMetadataButton } from './MobileSessionMetadata';
import { MobileSessionSwitcher } from './MobileSessionSwitcher';
import { MOBILE_HEADER_BUTTON_CLASS } from '@/components/ui/mobileHeader';
import { NotificationCenter } from '@/components/notifications/NotificationCenter';

const selectSessionTitle = (session: Session | undefined) => session?.title?.trim() || null;
const selectLiveSessionTitle = (session: Session | undefined) => (session ? session.title?.trim() ?? '' : null);

export const MobileHeader: React.FC<{
  onOpenSessions: () => void;
  onOpenWorkspace: () => void;
  onOpenSettings?: () => void;
  compactTitle?: boolean;
}> = ({ onOpenSessions, onOpenWorkspace, onOpenSettings, compactTitle = false }) => {
  const { t } = useI18n();
  const [metadataOpen, setMetadataOpen] = React.useState(false);
  const [switcherOpen, setSwitcherOpen] = React.useState(false);
  const titleRef = React.useRef<HTMLButtonElement>(null);
  const currentDirectory = useDirectoryStore((state) => state.currentDirectory);
  const currentSessionId = useSessionUIStore((state) => state.currentSessionId);
  const currentSessionDirectory = useSessionUIStore(
    React.useCallback((state) => (currentSessionId ? state.getDirectoryForSession(currentSessionId) : null), [currentSessionId]),
  );
  const effectiveDirectory = currentSessionDirectory || currentDirectory;
  const liveSessionTitle = useSessionSelector(currentSessionId, effectiveDirectory || undefined, selectLiveSessionTitle);
  const isNewSessionDraftOpen = useSessionUIStore((state) => Boolean(state.newSessionDraft?.open));
  const isGitRepo = useIsGitRepo(effectiveDirectory || null);
  const hasUncommittedChanges = useGitStore((state) => {
    if (!effectiveDirectory || isGitRepo !== true) return false;
    const status = state.directories.get(effectiveDirectory)?.status;
    return Boolean(status && !status.isClean);
  });

  const runOverviewKey = useUIStore((state) => state.runOverviewKey);
  const runTitle = useMultiRunTitle(runOverviewKey);
  const globalSessionTitle = useGlobalSessionsStore((state) => (
    currentSessionId && liveSessionTitle === null && !runOverviewKey
      ? selectSessionTitle(state.entityById.get(currentSessionId))
      : null
  ));
  const primaryLabel = (runOverviewKey ? runTitle : null)
    || liveSessionTitle
    || globalSessionTitle
    || (currentSessionId ? t('mobile.sessions.untitled') : t('sessions.switcher.draftTitle'));

  React.useEffect(() => {
    setMetadataOpen(false);
    setSwitcherOpen(false);
  }, [currentSessionId, effectiveDirectory]);

  const handleOpenSessions = React.useCallback(() => {
    setMetadataOpen(false);
    setSwitcherOpen(false);
    onOpenSessions();
  }, [onOpenSessions]);

  const handleMetadataOpenChange = React.useCallback((value: boolean | ((open: boolean) => boolean)) => {
    setMetadataOpen((current) => {
      const next = typeof value === 'function' ? value(current) : value;
      if (next) setSwitcherOpen(false);
      return next;
    });
  }, []);

  const toggleSwitcher = React.useCallback(() => {
    setSwitcherOpen((current) => {
      const next = !current;
      if (next) setMetadataOpen(false);
      return next;
    });
  }, []);

  return (
    <>
      <header
        data-theme-part="header"
        className="oc-mobile-header relative z-30 flex shrink-0 items-center gap-1 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80"
        style={{ paddingTop: 'var(--oc-mobile-header-top, 0px)' }}
      >
        <div className="oc-header-row flex h-[var(--oc-mobile-header-height)] w-full items-center gap-1">
          <button
            type="button"
            className={MOBILE_HEADER_BUTTON_CLASS}
            aria-label={t('mobile.sessions.openSheetAria')}
            onClick={handleOpenSessions}
            style={{ touchAction: 'manipulation' }}
          >
            <Icon name="list-unordered" className="size-5" />
          </button>

          <button
            ref={titleRef}
            type="button"
            className={cn(
              'group/title flex min-w-0 items-center rounded-md px-2 py-1.5 text-start',
              compactTitle ? 'shrink' : 'flex-1',
            )}
            aria-label={t('sessions.switcher.openAria')}
            aria-haspopup="dialog"
            aria-expanded={switcherOpen}
            onClick={toggleSwitcher}
            style={{ touchAction: 'manipulation' }}
          >
            <span className="flex min-w-0 items-center gap-1">
              <span dir="auto" className="block min-w-0 truncate oc-ui-start-align typography-ui-label font-medium text-foreground">{primaryLabel}</span>
              <Icon
                name="arrow-down-s"
                className={cn(
                  'size-4 shrink-0 text-muted-foreground transition-[rotate,color] duration-150 group-hover/title:text-foreground group-active/title:text-foreground motion-reduce:transition-none',
                  switcherOpen && 'rotate-180 text-foreground',
                )}
              />
            </span>
          </button>

          {compactTitle ? <div className="min-w-0 flex-1" /> : null}

          {runOverviewKey ? null : (
            <MobileSessionMetadataButton
              open={metadataOpen}
              onOpenChange={handleMetadataOpenChange}
              currentSessionId={currentSessionId}
              effectiveDirectory={effectiveDirectory}
              isNewSessionDraftOpen={isNewSessionDraftOpen}
            />
          )}

          <NotificationCenter
            variant="dialog"
            triggerClassName={MOBILE_HEADER_BUTTON_CLASS}
            iconClassName="size-5"
            onOpenSettings={onOpenSettings ?? (() => {
              const ui = useUIStore.getState();
              ui.setSettingsPage('notifications');
              ui.setSettingsDialogOpen(true);
            })}
          />

          <button
            type="button"
            className={MOBILE_HEADER_BUTTON_CLASS}
            aria-label={hasUncommittedChanges
              ? t('mobile.header.openWorkspaceWithChangesAria')
              : t('mobile.header.openWorkspaceAria')}
            onClick={() => {
              setMetadataOpen(false);
              setSwitcherOpen(false);
              onOpenWorkspace();
            }}
            style={{ touchAction: 'manipulation' }}
          >
            <Icon name="pencil-ruler-2" className="size-5" />
            {hasUncommittedChanges ? (
              <span
                className="absolute inset-e-1 top-1 size-2.5 rounded-full border-2 border-[var(--background)] bg-[var(--status-warning)]"
                aria-hidden
              />
            ) : null}
          </button>
        </div>
      </header>
      <MobileSessionSwitcher
        open={switcherOpen}
        onClose={() => setSwitcherOpen(false)}
        anchorRef={titleRef}
      />
    </>
  );
};
