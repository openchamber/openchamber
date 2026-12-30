import React from 'react';
import { SettingsInfoHint } from '@/components/sections/shared/SettingsInfoHint';
import { Icon } from "@/components/icon/Icon";
import type { Session } from '@/lib/opencode/model';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useSessions } from '@/sync/sync-context';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useDeviceInfo } from '@/lib/device';
import { canArchiveWorktrees, checkIsGitRepository } from '@/lib/gitApi';
import { archivedWorktreeLabel, useProjectWorktreeArchives } from '@/lib/worktrees/worktreeArchive';
import { useWorktreeArchiveActions } from '@/components/views/archive/useWorktreeArchiveActions';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { listProjectWorktrees } from '@/lib/worktrees/worktreeManager';
import { checkoutHoldsDirectory } from '@/lib/worktrees/worktreePaths';
import { sessionEvents } from '@/lib/sessionEvents';
import type { WorktreeMetadata } from '@/types/worktree';
import { formatPathForDisplay, cn } from '@/lib/utils';
import { SettingsSection } from '@/components/sections/shared/SettingsSection';
import { useI18n } from '@/lib/i18n';
import { useProjectWorktrees } from './useProjectWorktrees';

interface WorktreeSectionContentProps {
  projectRef: { id: string; path: string };
}

export const WorktreeSectionContent: React.FC<WorktreeSectionContentProps> = ({ projectRef: { id: projectId, path: projectPath } }) => {
  const { t } = useI18n();
  const { isMobile, isTablet } = useDeviceInfo();
  const alwaysShowActions = isMobile || isTablet;

  const getWorktreeMetadata = useSessionUIStore((s) => s.getWorktreeMetadata);
  const sessions = useSessions();
  const homeDirectory = useDirectoryStore((state) => state.homeDirectory);

  const [isGitRepoLocal, setIsGitRepoLocal] = React.useState<boolean | null>(null);

  const projectRef = React.useMemo(() => ({ id: projectId, path: projectPath }), [projectId, projectPath]);

  React.useEffect(() => {
    let cancelled = false;
    setIsGitRepoLocal(null);

    (async () => {
      try {
        const repoStatus = await checkIsGitRepository(projectPath);
        if (cancelled) return;
        setIsGitRepoLocal(repoStatus);
      } catch {
        // Ignore errors
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [projectPath]);

  const sessionsKey = React.useMemo(() => sessions.map(s => s.id).join(','), [sessions]);
  const { availableWorktrees, isLoadingWorktrees } = useProjectWorktrees(
    projectRef, isGitRepoLocal, sessionsKey, listProjectWorktrees,
  );

  const handleDeleteWorktree = React.useCallback((worktree: WorktreeMetadata) => {
    const normalize = (value: string): string => value.replace(/\\/g, '/').replace(/\/+$/, '');
    const normalizedWorktreePath = normalize(worktree.path);

    const directSessions = sessions.filter((session) => {
      const metadata = getWorktreeMetadata(session.id);
      if (metadata?.path && normalize(metadata.path) === normalizedWorktreePath) {
        return true;
      }

      const sessionDir = (session as { directory?: string }).directory;
      if (sessionDir) {
        const normalizedSessionDir = normalize(sessionDir);
        if (checkoutHoldsDirectory(normalizedWorktreePath, normalizedSessionDir)) {
          return true;
        }
      }

      return false;
    });

    const directSessionIds = new Set(directSessions.map((s) => s.id));

    const allKnownSessions = [
      ...useGlobalSessionsStore.getState().activeSessions,
      ...useGlobalSessionsStore.getState().archivedSessions,
    ];

    const findSubsessions = (parentIds: Set<string>): Session[] => {
      const subsessions = allKnownSessions.filter((session) => {
        const parentID = (session as Session & { parentID?: string | null }).parentID;
        return parentID && parentIds.has(parentID);
      });
      if (subsessions.length === 0) {
        return [];
      }
      const subsessionIds = new Set(subsessions.map((s) => s.id));
      return [...subsessions, ...findSubsessions(subsessionIds)];
    };

    const allSubsessions = findSubsessions(directSessionIds);

    const seenIds = new Set<string>();
    const allSessions = [...directSessions, ...allSubsessions].filter((session) => {
      if (seenIds.has(session.id)) {
        return false;
      }
      seenIds.add(session.id);
      return true;
    });

    sessionEvents.requestDelete({
      sessions: allSessions,
      mode: 'worktree',
      worktree,
    });
  }, [sessions, getWorktreeMetadata]);

  const archives = useProjectWorktreeArchives(canArchiveWorktrees() && isGitRepoLocal ? projectPath : null).archives;
  const archiveActions = useWorktreeArchiveActions();
  const [archiveAction, setArchiveAction] = React.useState<Readonly<Record<string, 'restore' | 'delete'>>>({});
  const pressArchive = (id: string, action: 'restore' | 'delete') => setArchiveAction((current) => ({ ...current, [id]: action }));

  const listTooltip = (
    <SettingsInfoHint>
      {t('settings.openchamber.worktrees.list.tooltip')}
    </SettingsInfoHint>
  );

  if (isGitRepoLocal === false) {
    return (
      <SettingsSection
        title={t('settings.projects.page.section.worktree')}
      >
        <p className="typography-meta text-muted-foreground">
          {t('settings.openchamber.worktrees.state.gitOnly')}
        </p>
      </SettingsSection>
    );
  }

  return (
      <SettingsSection
        title={t('settings.openchamber.worktrees.list.title')}
        titleAccessory={listTooltip}
      >
        {isLoadingWorktrees ? (
          <p className="typography-meta text-muted-foreground">{t('settings.openchamber.worktrees.list.loading')}</p>
        ) : availableWorktrees.length === 0 ? (
          <p className="typography-meta text-muted-foreground">
            {t('settings.openchamber.worktrees.list.empty')}
          </p>
        ) : (
          <div className="space-y-1">
            {availableWorktrees.map((worktree) => (
              <div
                key={worktree.path}
                className="group flex w-full items-center gap-2 py-1.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-2">
                    <p className="typography-meta min-w-0 truncate text-foreground">
                      {worktree.label || worktree.branch || t('settings.openchamber.worktrees.list.detachedHead')}
                    </p>
                  </div>
                  <p className="typography-micro truncate text-muted-foreground">
                    {formatPathForDisplay(worktree.path, homeDirectory)}
                  </p>
                </div>
                <Button
                  variant="destructive"
                  size="icon"
                  onClick={() => handleDeleteWorktree(worktree)}
                  className={cn(
                    'size-7 focus-visible:opacity-100',
                    alwaysShowActions ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                  )}
                  aria-label={t('settings.openchamber.worktrees.list.deleteWorktreeAria', { name: worktree.branch || worktree.label || worktree.path })}
                >
                  <Icon name="delete-bin" className="size-4" />
                </Button>
              </div>
            ))}
          </div>
        )}
        {archives.length > 0 ? (
          <div className="mt-4 space-y-1">
            <p className="typography-ui-label font-medium text-foreground">{t('settings.openchamber.worktrees.archived.title')}</p>
            {archives.map((archive) => {
              const label = archivedWorktreeLabel(archive);
              const busy = archiveActions.busyIds.has(archive.id);
              const restoring = busy && archiveAction[archive.id] === 'restore';
              const deleting = busy && archiveAction[archive.id] === 'delete';
              return (
                <div key={archive.id} className="group flex w-full items-center gap-2 py-1.5">
                  <div className="min-w-0 flex-1">
                    <p dir="auto" className="typography-meta min-w-0 truncate oc-ui-start-align text-foreground">{label}</p>
                    <p className="typography-micro truncate text-muted-foreground">
                      {archive.branch && archive.branch !== label ? `${archive.branch} · ` : ''}{formatPathForDisplay(archive.path, homeDirectory)}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="shrink-0"
                    disabled={busy}
                    aria-busy={restoring}
                    onClick={() => { pressArchive(archive.id, 'restore'); void archiveActions.restore(projectRef, archive); }}
                    aria-label={t('sessions.archive.worktree.restoreAria', { label })}
                  >
                    <ButtonFeedback state={restoring ? 'pending' : null}>
                      <Icon name="inbox-unarchive" className="size-3.5" />
                      {t('sessions.archive.worktree.restore')}
                    </ButtonFeedback>
                  </Button>
                  <Button
                    variant="destructive"
                    size="icon"
                    disabled={busy}
                    aria-busy={deleting}
                    onClick={() => { pressArchive(archive.id, 'delete'); void archiveActions.remove(projectRef, archive); }}
                    className={cn(
                      'size-7 focus-visible:opacity-100',
                      alwaysShowActions || deleting ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                    )}
                    aria-label={t('sessions.archive.worktree.deleteAria', { label })}
                  >
                    <ButtonFeedback state={deleting ? 'pending' : null}>
                      <Icon name="delete-bin" className="size-4" />
                    </ButtonFeedback>
                  </Button>
                </div>
              );
            })}
          </div>
        ) : null}
        {archiveActions.dialog}
      </SettingsSection>
  );
};
