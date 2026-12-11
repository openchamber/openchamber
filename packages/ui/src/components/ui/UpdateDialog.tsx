import React, { useState, useCallback, useEffect, useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { SimpleMarkdownRenderer } from '@/components/chat/MarkdownRenderer';
import { Icon } from "@/components/icon/Icon";
import { Spinner } from "@/components/ui/spinner";
import { cn } from '@/lib/utils';
import type { UpdateInfo, UpdateProgress } from '@/lib/desktop';
import { updateProgressPercent } from './updateProgress';
import { copyTextToClipboard } from '@/lib/clipboard';
import { openExternalUrl } from '@/lib/url';
import { getCurrentIntlLocale, useI18n } from '@/lib/i18n';
import { installWebUpdate, waitForUpdateApplied } from '@/lib/web-update';
import { formatCanaryBuild, parseCanaryVersion } from '@/lib/updateChannel';
import { formatReleaseDate, linkReleaseNoteMentions, parseReleaseNotesMarkdown, type ReleaseNotesContent } from '@/components/update/releaseNotes';
import { ReleaseNotesBody } from '@/components/update/ReleaseNotesBody';

type WebUpdateState = 'idle' | 'updating' | 'restarting' | 'reconnecting' | 'error' | 'failed';

interface UpdateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  info: UpdateInfo | null;
  downloading: boolean;
  downloaded: boolean;
  installing?: boolean;
  progress: UpdateProgress | null;
  error: string | null;
  onDownload: () => void;
  onRestart: () => void;
  onInstallWhenIdle?: () => Promise<boolean>;
  onCancelIdleInstall?: () => void;
  idlePhase?: 'idle' | 'waiting' | 'counting' | 'installing';
  idleReason?: string | null;
  idleRemainingMs?: number;
  runtimeType?: 'desktop' | 'web' | 'vscode' | 'mobile' | null;
}

const GITHUB_RELEASES_URL = 'https://github.com/openchamber/openchamber/releases';

type NotesGroup = { heading: string; bullets: string[] };

type ChangelogSection = {
  version: string;
  date: string;
  start: number;
  end: number;
  raw: string;
};

type ParsedChangelog =
  | {
      kind: 'raw';
      title: string;
      content: string;
    }
  | {
      kind: 'sections';
      title: string;
      sections: Array<{ version: string; dateLabel: string; content: string; canaryGroups: NotesGroup[] | null; notes: ReleaseNotesContent | null }>;
    };

function stripChangelogHeading(sectionRaw: string): string {
  return sectionRaw.replace(/^## \[[^\]]+\] - \d{4}-\d{2}-\d{2}\s*\n?/, '').trim();
}

function compareSemverDesc(a: string, b: string): number {
  const pa = a.split('.').map((v) => Number.parseInt(v, 10));
  const pb = b.split('.').map((v) => Number.parseInt(v, 10));
  for (let i = 0; i < 3; i += 1) {
    const da = Number.isFinite(pa[i]) ? (pa[i] as number) : 0;
    const db = Number.isFinite(pb[i]) ? (pb[i] as number) : 0;
    if (da !== db) {
      return db - da;
    }
  }
  return 0;
}

function parseChangelogSections(body: string): ChangelogSection[] {
  const re = /^## \[(\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?)\] - (\d{4}-\d{2}-\d{2})\s*$/gm;
  const matches: Array<{ version: string; date: string; start: number }> = [];

  let m: RegExpExecArray | null;
  while ((m = re.exec(body)) !== null) {
    matches.push({
      version: m[1] ?? '',
      date: m[2] ?? '',
      start: m.index,
    });
  }

  if (matches.length === 0) {
    return [];
  }

  return matches.map((match, idx) => {
    const end = matches[idx + 1]?.start ?? body.length;
    const raw = body.slice(match.start, end).trim();
    return { version: match.version, date: match.date, start: match.start, end, raw };
  });
}

const CANARY_GROUP_LIMIT = 8;

function splitNotesGroups(content: string): NotesGroup[] | null {
  const groups: NotesGroup[] = [];
  for (const line of content.split('\n')) {
    const heading = /^### (.+)$/.exec(line);
    if (heading) {
      groups.push({ heading: heading[1] ?? '', bullets: [] });
    } else if (line.startsWith('- ') && groups.length > 0) {
      groups[groups.length - 1]?.bullets.push(line);
    } else if (line.trim()) {
      return null;
    }
  }
  return groups.length > 0 ? groups : null;
}

const NotesGroupList: React.FC<{ group: NotesGroup }> = ({ group }) => {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const hidden = group.bullets.length - CANARY_GROUP_LIMIT;
  const shown = expanded || hidden <= 0 ? group.bullets : group.bullets.slice(0, CANARY_GROUP_LIMIT);
  return (
    <div className="[&+&]:mt-4">
      <SimpleMarkdownRenderer content={`### ${group.heading}\n\n${shown.join('\n')}`} disableLinkSafety={true} enableFileReferences={false} />
      {hidden > 0 && (
        <button
          type="button"
          className="mt-1 typography-meta text-[var(--primary-base)] hover:underline"
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? t('updateDialog.changelog.showLess') : t('updateDialog.changelog.showMore', { count: hidden })}
        </button>
      )}
    </div>
  );
};

export const UpdateDialog: React.FC<UpdateDialogProps> = ({
  open,
  onOpenChange,
  info,
  downloading,
  downloaded,
  installing = false,
  progress,
  error,
  onDownload,
  onRestart,
  onInstallWhenIdle,
  onCancelIdleInstall,
  idlePhase = 'idle',
  idleReason = null,
  idleRemainingMs = 0,
  runtimeType = 'desktop',
}) => {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const [webUpdateState, setWebUpdateState] = useState<WebUpdateState>('idle');
  const [webError, setWebError] = useState<string | null>(null);
  const [unwritableDirectory, setUnwritableDirectory] = useState<string | null>(null);
  const [stillRunningVersion, setStillRunningVersion] = useState<string | null>(null);

  const releaseUrl = info?.version
    ? (info.releaseUrl || `${GITHUB_RELEASES_URL}/tag/${parseCanaryVersion(info.version) ? 'canary' : `v${info.version}`}`)
    : GITHUB_RELEASES_URL;
  const describeChangeCount = (groups: NotesGroup[]) => {
    const count = groups.reduce((total, group) => total + group.bullets.length, 0);
    return count === 1 ? t('updateDialog.changelog.changeCountSingle') : t('updateDialog.changelog.changeCountPlural', { count });
  };
  const bothCanary = Boolean(parseCanaryVersion(info?.currentVersion) && parseCanaryVersion(info?.version));
  const describeVersion = (version: string, beside: string | undefined) => {
    const canary = parseCanaryVersion(version);
    if (!canary) return version;
    const values = { version: canary.release, date: formatCanaryBuild(canary, getCurrentIntlLocale(), parseCanaryVersion(beside)) };
    return bothCanary ? t('updateDialog.canary.build', values) : t('updateDialog.canary.version', values);
  };
  const mobileUpdateUrl = info?.downloadUrl || releaseUrl;

  const progressPercent = updateProgressPercent(progress);
  const offersIdleInstall = runtimeType === 'desktop';
  const idleQueued = offersIdleInstall && (idlePhase === 'waiting' || idlePhase === 'counting');
  const idleSeconds = Math.max(0, Math.ceil(idleRemainingMs / 1000));
  const idleFailure = !idleQueued && idleReason === 'install-failed'
    ? t('updateDialog.idle.reason.install-failed')
    : null;

  const isWebRuntime = runtimeType === 'web';
  const desktopHostInstall = isWebRuntime && info?.installBlocked === 'desktop-host';
  const needsNewerOpenCode = isWebRuntime && info?.installBlocked === 'opencode-version';
  const isMobileRuntime = runtimeType === 'mobile';
  const updateCommand = unwritableDirectory ? 'sudo openchamber update' : (info?.updateCommand || 'openchamber update');

  useEffect(() => {
    if (!open) {
      setWebUpdateState('idle');
      setWebError(null);
      setUnwritableDirectory(null);
      setStillRunningVersion(null);
    }
  }, [open]);

  const handleCopyCommand = async () => {
    const result = await copyTextToClipboard(updateCommand);
    if (result.ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleOpenExternal = useCallback(async (url: string) => {
    await openExternalUrl(url, { system: true });
  }, []);
  const handleWebUpdate = useCallback(async () => {
    setWebUpdateState('updating');
    setWebError(null);
    setUnwritableDirectory(null);

    const result = await installWebUpdate();

    if (!result.success) {
      setWebUpdateState('error');
      setWebError(result.error || t('updateDialog.error.updateFailed'));
      setUnwritableDirectory(result.unwritableDirectory ?? null);
      return;
    }

    if (result.autoRestart) {
      setWebUpdateState('restarting');
      await new Promise(resolve => setTimeout(resolve, 2000));
    }

    setWebUpdateState('reconnecting');

    const applied = await waitForUpdateApplied(result.target, info?.currentVersion);

    if (applied.status === 'applied') {
      window.location.reload();
    } else if (applied.status === 'install-failed' || applied.status === 'unchanged') {
      setWebUpdateState('failed');
      setStillRunningVersion(applied.currentVersion || info?.currentVersion || '');
    } else {
      setWebUpdateState('error');
      setWebError(applied.status === 'failed' ? applied.error : t('updateDialog.error.takingLonger'));
    }
  }, [info?.currentVersion, t]);

  const handleMobileUpdate = useCallback(() => {
    void handleOpenExternal(mobileUpdateUrl);
  }, [handleOpenExternal, mobileUpdateUrl]);

  const isWebUpdating = webUpdateState !== 'idle' && webUpdateState !== 'error' && webUpdateState !== 'failed';
  const installFailure = webUpdateState === 'failed' && stillRunningVersion !== null
    ? t('updateDialog.error.installFailed', { version: describeVersion(stillRunningVersion, info?.version) })
    : null;
  const updateError = unwritableDirectory
    ? t('updateDialog.error.npmPermissionDenied', { directory: unwritableDirectory })
    : error || webError || installFailure || idleFailure;

  const changelog = useMemo<ParsedChangelog | null>(() => {
    if (!info?.body) {
      return null;
    }

    const body = info.body.trim();
    if (!body) {
      return null;
    }

    const sections = parseChangelogSections(body);

    if (sections.length === 0) {
      return {
        kind: 'raw',
        title: t('updateDialog.changelog.title'),
        content: linkReleaseNoteMentions(body),
      };
    }

    const sorted = [...sections].sort((a, b) => compareSemverDesc(a.version, b.version));
    return {
      kind: 'sections',
      title: t('updateDialog.changelog.title'),
      sections: sorted.map((section, index) => {
        const stripped = stripChangelogHeading(section.raw) || body;
        const content = linkReleaseNoteMentions(stripped);
        const canary = parseCanaryVersion(section.version);
        const sameDayBuild = canary
          ? sorted
            .filter((_, other) => other !== index)
            .map((other) => parseCanaryVersion(other.version))
            .find((other) => other?.builtOn.getTime() === canary.builtOn.getTime())
          : null;
        return {
          version: section.version,
          dateLabel: canary ? formatCanaryBuild(canary, getCurrentIntlLocale(), sameDayBuild) : formatReleaseDate(section.date),
          content,
          canaryGroups: canary ? splitNotesGroups(content) : null,
          notes: canary ? null : parseReleaseNotesMarkdown(stripped),
        };
      }),
    };
  }, [info?.body, t]);

  return (
    <Dialog open={open} onOpenChange={isWebUpdating ? undefined : onOpenChange}>
      <DialogContent className="max-w-4xl p-5 border-[var(--interactive-border)]" showCloseButton={true}>
        
        <div className="flex items-center mb-1">
          <DialogTitle className="flex items-center gap-2.5">
            <Icon name="download-cloud" className="h-5 w-5 text-[var(--primary-base)]" />
            <span className="text-lg font-semibold text-foreground">
              {webUpdateState === 'restarting' || webUpdateState === 'reconnecting'
                ? t('updateDialog.header.updating')
                : t('updateDialog.header.updateAvailable')}
            </span>
          </DialogTitle>

          {(info?.currentVersion || info?.version) && (
            <div className="flex items-center gap-2 font-mono text-sm ms-3">
              {bothCanary && (
                <span className="text-muted-foreground">{t('updateDialog.canary.pair')}</span>
              )}
              {info?.currentVersion && (
                <span className="text-muted-foreground">{describeVersion(info.currentVersion, info.version)}</span>
              )}
              {info?.currentVersion && info?.version && (
                <span className="text-muted-foreground/50">→</span>
              )}
              {info?.version && (
                <span className="text-[var(--primary-base)] font-medium">{describeVersion(info.version, info.currentVersion)}</span>
              )}
            </div>
          )}
        </div>

        <div className="space-y-2">

          {isWebRuntime && isWebUpdating && (
            <div className="rounded-lg bg-surface-elevated/30 p-5 border border-border">
              <div className="flex items-center gap-3">
                <Spinner className="h-5 w-5 text-[var(--primary-base)]" />
                <div className="typography-ui-label text-foreground">
                  {webUpdateState === 'updating' && t('updateDialog.status.installingUpdate')}
                  {webUpdateState === 'restarting' && t('updateDialog.status.serverRestarting')}
                  {webUpdateState === 'reconnecting' && t('updateDialog.status.waitingForServer')}
                </div>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                {t('updateDialog.status.autoReloadHint')}
              </p>
            </div>
          )}

          {changelog && !isWebUpdating && (
              <div className="rounded-lg border border-border bg-surface-elevated/20 overflow-hidden">
              <ScrollableOverlay
                className="max-h-[400px] p-0"
                fillContainer={false}
              >
                {changelog.kind === 'raw' ? (
                  <div
                    className="p-4 typography-markdown-body text-foreground leading-relaxed break-words [&_a]:!text-[var(--primary-base)] [&_a]:!no-underline [&_a:hover]:!underline [&_h3]:!mt-4 [&_h3]:!mb-1.5 [&_h3]:!text-xs [&_h3]:!font-medium [&_h3]:!uppercase [&_h3]:!tracking-wide [&_h3]:!text-muted-foreground [&_h3:first-child]:!mt-0"
                    onClickCapture={(e) => {
                      const target = e.target as HTMLElement;
                      const a = target.closest('a');
                      if (a && a.href) {
                        e.preventDefault();
                        e.stopPropagation();
                        void handleOpenExternal(a.href);
                      }
                    }}
                  >
                    <SimpleMarkdownRenderer content={changelog.content} disableLinkSafety={true} enableFileReferences={false} />
                  </div>
                ) : (
                  <div className="divide-y divide-border">
                    {changelog.sections.map((section) => (
                      <div key={section.version} className="p-4">
                        <div className="flex items-center gap-3 mb-3">
                          <span className="typography-ui-label font-mono text-[var(--primary-base)] bg-[var(--primary-base)]/10 px-1.5 py-0.5 rounded">
                            {section.canaryGroups ? t('updateDialog.canary.night', { date: section.dateLabel }) : `v${section.version}`}
                          </span>
                          <span className="text-sm font-medium text-muted-foreground">
                            {section.canaryGroups ? describeChangeCount(section.canaryGroups) : section.dateLabel}
                          </span>
                        </div>
                        <div
                          className="typography-markdown-body text-foreground leading-relaxed break-words [&_a]:!text-[var(--primary-base)] [&_a]:!no-underline [&_a:hover]:!underline [&_h3]:!mt-4 [&_h3]:!mb-1.5 [&_h3]:!text-xs [&_h3]:!font-medium [&_h3]:!uppercase [&_h3]:!tracking-wide [&_h3]:!text-muted-foreground [&_h3:first-child]:!mt-0"
                          onClickCapture={(e) => {
                            const target = e.target as HTMLElement;
                            const a = target.closest('a');
                            if (a && a.href) {
                              e.preventDefault();
                              e.stopPropagation();
                              void handleOpenExternal(a.href);
                            }
                          }}
                        >
                          {section.canaryGroups
                            ? section.canaryGroups.map((group) => <NotesGroupList key={group.heading} group={group} />)
                            : section.notes
                              ? <ReleaseNotesBody notes={section.notes} folded={true} />
                              : <SimpleMarkdownRenderer content={section.content} disableLinkSafety={true} enableFileReferences={false} />}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </ScrollableOverlay>
            </div>
          )}

          {isWebRuntime && info?.packageManager !== 'electron' && info?.installBlocked !== 'manual-install' && (webUpdateState === 'error' || webUpdateState === 'failed') && (
            <div className="space-y-2 mt-4">
              <div className="flex items-center gap-2 typography-meta text-muted-foreground">
                <Icon name="terminal" className="h-4 w-4" />
                <span>{t(unwritableDirectory ? 'updateDialog.fallback.runAsRoot' : 'updateDialog.fallback.updateViaTerminal')}</span>
              </div>
              <div className="flex items-center gap-2 p-1 ps-3 bg-surface-elevated/50 rounded-md border border-border">
                <ScrollableOverlay as="code" outerClassName="overlay-scrollbar-wrapper--no-gutter flex-1 min-w-0" fillContainer={false} className="font-mono text-sm text-foreground whitespace-nowrap">
                  {updateCommand}
                </ScrollableOverlay>
                <button
                  onClick={handleCopyCommand}
                  className={cn(
                    'flex items-center justify-center p-2 rounded',
                    'text-muted-foreground hover:text-foreground hover:bg-[var(--interactive-hover)]',
                    'transition-colors',
                    copied && 'text-[var(--status-success)]'
                  )}
                  title={copied ? t('updateDialog.actions.copied') : t('updateDialog.actions.copyCommand')}
                >
                  {copied ? (
                    <Icon name="check" className="h-4 w-4" />
                  ) : (
                    <Icon name="clipboard" className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
          )}

          {!isWebRuntime && !isMobileRuntime && downloading && (
            <div className="space-y-2 mt-4">
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">{t('updateDialog.status.downloadingPayload')}</span>
                <span className="font-mono text-foreground">{progressPercent}%</span>
              </div>
              <div className="h-1.5 bg-[var(--surface-subtle)] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[var(--primary-base)] transition-all duration-300"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
          )}

          {desktopHostInstall && (
            <p className="mt-4 typography-meta text-muted-foreground">
              {t('updateDialog.desktopHostInstall', { version: info?.version || '' })}
            </p>
          )}

          {needsNewerOpenCode && (
            <p className="mt-4 typography-meta text-[var(--status-warning)]">
              {t('updateDialog.openCodeTooOld', {
                version: describeVersion(info?.version || '', info?.currentVersion),
                required: info?.requiredOpenCodeVersion || '',
                current: info?.openCodeVersion || '',
              })}
            </p>
          )}

          {updateError && (
            <div className="p-3 mt-4 bg-[var(--status-error-background)] border border-[var(--status-error-border)] rounded-lg">
              <p className="text-sm text-[var(--status-error)]">{updateError}</p>
            </div>
          )}
        </div>

        <div className="mt-4 flex items-center justify-between gap-4">
          <a
            href={releaseUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors shrink-0"
          >
            <Icon name="external-link" className="h-4 w-4" />
            GitHub
          </a>

          <div className="flex-1 flex flex-wrap items-center justify-end gap-2">
            {!isWebRuntime && !isMobileRuntime && !downloaded && !downloading && !idleQueued && (
              <button
                onClick={onDownload}
                className="flex items-center justify-center gap-2 px-5 py-2 rounded-md text-sm font-medium bg-[var(--primary-base)] text-[var(--primary-foreground)] hover:opacity-90 transition-opacity"
              >
                <Icon name="download" className="h-4 w-4" />
                {t('updateDialog.actions.downloadUpdate')}
              </button>
            )}

            {!isWebRuntime && !isMobileRuntime && downloading && (
              <button
                disabled
                className="flex items-center justify-center gap-2 px-5 py-2 rounded-md text-sm font-medium bg-[var(--primary-base)]/50 text-[var(--primary-foreground)] cursor-not-allowed"
              >
                <Spinner className="h-4 w-4" />
                {t('updateDialog.status.downloading')}
              </button>
            )}

            {!isWebRuntime && !isMobileRuntime && downloaded && installing && (
              <button
                disabled
                className="flex items-center justify-center gap-2 px-5 py-2 rounded-md text-sm font-medium bg-[var(--status-success)]/50 text-white cursor-not-allowed"
              >
                <Spinner className="h-4 w-4" />
                {t('updateDialog.status.restarting')}
              </button>
            )}

            {idleQueued && !installing && (
              <div className="flex items-center justify-end gap-3">
                <p className="text-sm text-muted-foreground text-end">
                  {idlePhase === 'counting'
                    ? t(idleSeconds === 1 ? 'updateDialog.idle.countingOne' : 'updateDialog.idle.counting', { seconds: idleSeconds })
                    : t('updateDialog.idle.waiting')}
                </p>
                <button
                  onClick={onCancelIdleInstall}
                  className="flex items-center justify-center gap-2 px-5 py-2 rounded-md text-sm font-medium border border-[var(--border)] text-foreground hover:bg-[var(--interactive-hover)] transition-colors"
                >
                  {t('updateDialog.actions.cancelIdleInstall')}
                </button>
              </div>
            )}

            {offersIdleInstall && downloaded && !installing && !idleQueued && onInstallWhenIdle && (
              <button
                onClick={() => {
                  void onInstallWhenIdle().then((queued) => { if (queued) onOpenChange(false); });
                }}
                className="flex items-center justify-center gap-2 px-5 py-2 rounded-md text-sm font-medium border border-[var(--border)] text-foreground hover:bg-[var(--interactive-hover)] transition-colors"
              >
                {t('updateDialog.actions.installWhenIdle')}
              </button>
            )}

            {!isWebRuntime && !isMobileRuntime && downloaded && !installing && !idleQueued && (
              <button
                onClick={onRestart}
                className="flex items-center justify-center gap-2 px-5 py-2 rounded-md text-sm font-medium bg-[var(--status-success)] text-white hover:opacity-90 transition-opacity"
              >
                <Icon name="restart" className="h-4 w-4" />
                {t('updateDialog.actions.restartToUpdate')}
              </button>
            )}

            {isMobileRuntime && (
              <Button
                onClick={handleMobileUpdate}
                size="default"
              >
                <Icon name="external-link" className="h-4 w-4" />
                {t('updateDialog.actions.openMobileUpdate')}
              </Button>
            )}

            {isWebRuntime && webUpdateState === 'failed' && (
              <button
                onClick={() => onOpenChange(false)}
                className="flex items-center justify-center gap-2 px-5 py-2 rounded-md text-sm font-medium border border-[var(--border)] text-foreground hover:bg-[var(--interactive-hover)] transition-colors"
              >
                {t('dialog.common.actions.close')}
              </button>
            )}

            {isWebRuntime && !isWebUpdating && webUpdateState !== 'failed' && !desktopHostInstall && (
              <button
                onClick={handleWebUpdate}
                disabled={needsNewerOpenCode}
                className="flex items-center justify-center gap-2 px-5 py-2 rounded-md text-sm font-medium bg-[var(--primary-base)] text-[var(--primary-foreground)] hover:opacity-90 transition-opacity disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Icon name="download" className="h-4 w-4" />
                {t('updateDialog.actions.updateNow')}
              </button>
            )}

            {isWebRuntime && isWebUpdating && (
              <button
                disabled
                className="flex items-center justify-center gap-2 px-5 py-2 rounded-md text-sm font-medium bg-[var(--primary-base)]/50 text-[var(--primary-foreground)] cursor-not-allowed"
              >
                <Spinner className="h-4 w-4" />
                {t('updateDialog.status.updating')}
              </button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
