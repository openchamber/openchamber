import React, { useState, useCallback, useEffect, useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Banner } from '@/components/ui/banner';
import { StableLabel } from './StableLabel';
import { useTransientFlag } from '@/hooks/useTransientFlag';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { SimpleMarkdownRenderer } from '@/components/chat/MarkdownRenderer';
import { Icon } from "@/components/icon/Icon";
import { Spinner } from "@/components/ui/spinner";
import { cn } from '@/lib/utils';
import type { UpdateInfo, UpdateProgress } from '@/lib/desktop';
import { updateProgressPercent } from './updateProgress';
import { copyTextToClipboard } from '@/lib/clipboard';
import { openExternalUrl } from '@/lib/url';
import { getCurrentIntlLocale, getIntlLocale, useI18n } from '@/lib/i18n';
import { installWebUpdate, waitForUpdateApplied } from '@/lib/web-update';
import { formatCanaryBuild, parseCanaryVersion } from '@/lib/updateChannel';
import { formatReleaseDate, linkReleaseNoteMentions, parseReleaseNotesMarkdown, type ReleaseNotesContent } from '@/components/update/releaseNotes';
import { ContainerUpdateNotice } from '@/components/update/ContainerUpdateNotice';
import { ReleaseNotesBody } from '@/components/update/ReleaseNotesBody';
import { ReleaseIllustration } from '@/components/update/ReleaseIllustration';
import { useUpdateStore } from '@/stores/useUpdateStore';
import { formatFileSize } from '@/lib/fileSize';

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
  raw: string;
};

type ParsedChangelog =
  | {
      kind: 'raw';
      content: string;
    }
  | {
      kind: 'sections';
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
    return { version: match.version, date: match.date, raw };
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
          className="mt-1 typography-meta text-muted-foreground transition-colors hover:text-foreground"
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
  downloading: manualDownload,
  downloaded,
  installing = false,
  progress: manualProgress,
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
  const { t, locale } = useI18n();
  const [copied, confirmCopied] = useTransientFlag();
  const [webUpdateState, setWebUpdateState] = useState<WebUpdateState>('idle');
  const [webError, setWebError] = useState<string | null>(null);
  const [unwritableDirectory, setUnwritableDirectory] = useState<string | null>(null);
  const [refusedInContainer, setRefusedInContainer] = useState(false);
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

  const transfer = useUpdateStore(s => open && runtimeType === 'desktop' && s.transfer?.version === info?.version ? s.transfer : null);
  const desktopInstallFailure = useUpdateStore(s => open && runtimeType === 'desktop' && s.installFailureVersion === info?.version ? s.installFailure : null);
  const downloading = !downloaded && (manualDownload || transfer?.status === 'downloading');
  const progress = transfer?.progress ?? manualProgress;
  const progressPercent = updateProgressPercent(progress);
  const offersIdleInstall = runtimeType === 'desktop';
  const idleQueued = offersIdleInstall && (idlePhase === 'waiting' || idlePhase === 'counting');
  const idleSeconds = Math.max(0, Math.ceil(idleRemainingMs / 1000));
  const idleFailure = !idleQueued && idleReason === 'install-failed'
    ? t('updateDialog.idle.reason.install-failed')
    : null;

  const isWebRuntime = runtimeType === 'web';
  const desktopHostInstall = isWebRuntime && info?.installBlocked === 'desktop-host';
  const manualInstall = isWebRuntime && info?.installBlocked === 'manual-install';
  const serviceManagerInstall = isWebRuntime && info?.installBlocked === 'service-manager';
  const containerInstall = isWebRuntime && (info?.installBlocked === 'container' || refusedInContainer);
  const webInstallBlocked = desktopHostInstall || containerInstall || manualInstall || serviceManagerInstall;
  const needsNewerOpenCode = isWebRuntime && info?.installBlocked === 'opencode-version';
  const isMobileRuntime = runtimeType === 'mobile';
  const updateCommand = unwritableDirectory ? 'sudo openchamber update' : (info?.updateCommand || 'openchamber update');

  useEffect(() => {
    if (!open) {
      setWebUpdateState('idle');
      setWebError(null);
      setUnwritableDirectory(null);
      setRefusedInContainer(false);
      setStillRunningVersion(null);
    }
  }, [open]);

  const handleCopyCommand = async () => {
    const result = await copyTextToClipboard(updateCommand);
    if (result.ok) confirmCopied();
  };

  const handleOpenExternal = useCallback(async (url: string) => {
    await openExternalUrl(url);
  }, []);
  const handleWebUpdate = useCallback(async () => {
    setWebUpdateState('updating');
    setWebError(null);
    setUnwritableDirectory(null);

    const result = await installWebUpdate();

    if (!result.success) {
      if (result.refusedInContainer) {
        setWebUpdateState('idle');
        setRefusedInContainer(true);
        return;
      }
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
  const downloadReason = transfer?.status === 'failed' ? transfer.reason : null;
  const downloadFailure = downloadReason === 'missing-config' || error?.includes('app-update.yml')
    ? t('updateDialog.error.missingConfig')
    : transfer?.status === 'failed'
      ? [t('updateDialog.error.download'), downloadReason && downloadReason !== 'download' ? `(${downloadReason})` : null].filter(Boolean).join(' ')
      : null;
  const updateError = unwritableDirectory
    ? t('updateDialog.error.npmPermissionDenied', { directory: unwritableDirectory })
    : downloadFailure || error || desktopInstallFailure || webError || installFailure || idleFailure;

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
        content: linkReleaseNoteMentions(body),
      };
    }

    const sorted = [...sections].sort((a, b) => compareSemverDesc(a.version, b.version));
    return {
      kind: 'sections',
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
          dateLabel: canary ? formatCanaryBuild(canary, getIntlLocale(locale), sameDayBuild) : formatReleaseDate(section.date, getIntlLocale(locale)),
          content,
          canaryGroups: canary ? splitNotesGroups(content) : null,
          notes: canary ? null : parseReleaseNotesMarkdown(stripped),
        };
      }),
    };
  }, [info?.body, locale]);

  const first = changelog?.kind === 'sections' ? changelog.sections[0] : null;
  const latest = first?.version === info?.version ? first : null;
  const art = latest?.notes?.presentation;
  return (
    <Dialog open={open} onOpenChange={isWebUpdating ? undefined : onOpenChange}>
      <DialogContent className={cn('@container max-w-[720px] gap-0 p-0', changelog?.kind === 'sections' && 'h-[660px]')} showCloseButton={!isWebUpdating}>
        <div className={cn('relative shrink-0 px-5 pt-5 pb-4', art ? 'min-h-28 pe-[112px] @min-[361px]:pe-[148px] @min-[461px]:pe-[210px]' : 'pe-12')}>
          {art && <ReleaseIllustration presentation={art} className="pointer-events-none absolute end-0 top-[31px] w-[115px] @min-[361px]:top-5 @min-[361px]:w-[155px] @min-[461px]:end-3 @min-[461px]:top-0 @min-[461px]:w-[220px]" />}
          <p className="typography-meta text-muted-foreground">{runtimeType === 'desktop' ? 'OpenChamber Desktop' : isWebRuntime ? 'OpenChamber Server' : 'OpenChamber'}</p>
          <DialogTitle className="mt-1 text-[21px] font-semibold leading-tight text-foreground">
              {isWebUpdating
                ? t('updateDialog.header.updating')
                : info?.version && !parseCanaryVersion(info.version) && changelog
                  ? t('updateDialog.whatsNew', { version: info.version })
                  : t('updateDialog.header.updateAvailable')}
          </DialogTitle>

          {(info?.currentVersion || info?.version) && (
            <div dir="ltr" className="mt-1.5 flex flex-wrap items-center gap-x-2 font-mono text-xs text-muted-foreground rtl:justify-end">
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
                <span className="text-[var(--primary-text)] font-medium">{describeVersion(info.version, info.currentVersion)}</span>
              )}
              {latest && !parseCanaryVersion(latest.version) && <span>· {latest.dateLabel}</span>}
            </div>
          )}
        </div>

        <div className={cn('flex-auto overflow-y-auto overlay-scrollbar-target space-y-2 px-5 pb-4', changelog && !isWebUpdating && 'min-h-24')}>

          {isWebRuntime && isWebUpdating && (
            <div className="oc-tile rounded-[var(--oc-radius-tile)] p-4">
              <div className="flex items-center gap-3">
                <Spinner className="size-4 text-muted-foreground" />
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
              <div key={info?.version}>
                {changelog.kind === 'raw' ? (
                  <div
                    className="p-4 typography-markdown-body text-foreground leading-relaxed break-words [&_a]:!text-[var(--primary-text)] [&_a]:!no-underline [&_a:hover]:!underline [&_h3]:!mt-4 [&_h3]:!mb-1.5 [&_h3]:!text-xs [&_h3]:!font-medium [&_h3]:!text-muted-foreground [&_h3:first-child]:!mt-0"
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
                    {changelog.sections.map((section) => {
                      const Wrapper = section === latest ? 'div' : 'details';
                      const Heading = section === latest ? 'div' : 'summary';
                      return <Wrapper key={section.version} className={section === latest ? 'pb-2' : 'py-2'}>
                        {(section !== latest || section.canaryGroups) && <Heading className="cursor-pointer typography-meta">
                          <span className="typography-ui-label font-mono rounded-[calc(5px*var(--oc-corners,1))] bg-[color-mix(in_srgb,var(--foreground)_6%,transparent)] px-1.5 py-0.5 text-foreground">
                            {section.canaryGroups ? t('updateDialog.canary.night', { date: section.dateLabel }) : `v${section.version}`}
                          </span>
                          <span className="ms-2 text-muted-foreground">
                            {section.canaryGroups ? describeChangeCount(section.canaryGroups) : section.dateLabel}
                          </span>
                        </Heading>}
                        <div
                          className="typography-markdown-body text-foreground leading-relaxed break-words [&_a]:!text-[var(--primary-text)] [&_a]:!no-underline [&_a:hover]:!underline [&_h3]:!mt-4 [&_h3]:!mb-1.5 [&_h3]:!text-xs [&_h3]:!font-medium [&_h3]:!text-muted-foreground [&_h3:first-child]:!mt-0"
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
                              ? <ReleaseNotesBody notes={section.notes} folded compact />
                              : <SimpleMarkdownRenderer content={section.content} disableLinkSafety={true} enableFileReferences={false} />}
                        </div>
                      </Wrapper>;
                    })}
                  </div>
                )}
            </div>
          )}

          {isWebRuntime && info?.packageManager !== 'electron' && info?.installBlocked !== 'manual-install' && !containerInstall && (serviceManagerInstall || webUpdateState === 'error' || webUpdateState === 'failed') && (
            <div className="space-y-2 mt-4">
              {serviceManagerInstall ? (
                <p className="typography-meta text-muted-foreground">
                  {t('settings.openchamber.about.serviceManagerUpdate', { version: describeVersion(info?.version || '', info?.currentVersion) })}
                </p>
              ) : (
                <div className="flex items-center gap-2 typography-meta text-muted-foreground">
                  <Icon name="terminal" className="h-4 w-4" />
                  <span>{t(unwritableDirectory ? 'updateDialog.fallback.runAsRoot' : 'updateDialog.fallback.updateViaTerminal')}</span>
                </div>
              )}
              <div className="flex items-center gap-2 oc-tile rounded-md p-1 ps-3">
                <ScrollableOverlay as="code" outerClassName="overlay-scrollbar-wrapper--no-gutter flex-1 min-w-0" fillContainer={false} className="font-mono text-sm text-foreground whitespace-nowrap">
                  {updateCommand}
                </ScrollableOverlay>
                <Button variant="ghost" size="icon" onClick={handleCopyCommand} title={t('updateDialog.actions.copyCommand')} aria-label={t('updateDialog.actions.copyCommand')}>
                  <Icon name={copied ? 'check' : 'clipboard'} className="size-4" />
                </Button>
                <span role="status" className="sr-only">{copied ? t('updateDialog.actions.copied') : null}</span>
              </div>
            </div>
          )}

          {desktopHostInstall && (
            <p className="mt-4 typography-meta text-muted-foreground">
              {t('updateDialog.desktopHostInstall', { version: info?.version || '' })}
            </p>
          )}

          {containerInstall && (
            <div className="mt-4">
              <ContainerUpdateNotice info={info} version={describeVersion(info?.version || '', info?.currentVersion)} />
            </div>
          )}

          {manualInstall && (
            <p className="mt-4 typography-meta text-muted-foreground">
              {t('settings.openchamber.about.manualInstallUpdate', { version: describeVersion(info?.version || '', info?.currentVersion) })}
            </p>
          )}

          {needsNewerOpenCode && (
            <Banner tone="warning" className="mt-4">
              {t('updateDialog.openCodeTooOld', {
                version: describeVersion(info?.version || '', info?.currentVersion),
                required: info?.requiredOpenCodeVersion || '',
                current: info?.openCodeVersion || '',
              })}
            </Banner>
          )}

        </div>
        <div className="shrink-0 border-t border-border px-5 py-3">
        {updateError && (
          <p role="alert" className="mb-3 max-h-[18dvh] overflow-y-auto text-sm text-[var(--error-text)] [overflow-wrap:anywhere]">{updateError}</p>
        )}
        {runtimeType === 'desktop' && downloading && (
          <div className="mb-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between typography-meta text-muted-foreground">
              <span>{t('updateDialog.status.downloading')}</span>
              <span dir="ltr" className="font-mono">{formatFileSize(progress?.downloaded)}{progress?.total ? ` / ${formatFileSize(progress.total)} · ${progressPercent}%` : null}</span>
            </div>
            <progress aria-label={t('updateDialog.status.downloading')} max={100} value={progress?.total ? progressPercent : undefined} className="block h-1 w-full accent-[var(--foreground)]" />
          </div>
        )}
        {runtimeType === 'desktop' && downloaded && !idleQueued && (
          <p className={cn('mb-2 flex items-center gap-1 typography-meta text-foreground', installing && 'invisible')} title={info?.deferred ? t('updateDialog.deferred') : undefined}>
            <Icon name="check" className="size-4 text-[var(--status-success)]" />{t('updateDialog.ready')}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <a
            href={releaseUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors shrink-0"
          >
            <Icon name="external-link" className="h-4 w-4" />
            GitHub
          </a>

          <div className="ms-auto flex max-w-full flex-wrap items-center justify-end gap-2 [&_button]:h-auto [&_button]:min-h-8 [&_button]:max-w-full [&_button]:py-1 [&_button]:whitespace-normal">
            {!isWebRuntime && !isMobileRuntime && !downloaded && !downloading && !idleQueued && (
              <Button onClick={onDownload}>
                <Icon name="download" className="h-4 w-4" />
                {updateError ? t('common.image.retry') : t('updateDialog.actions.downloadUpdate')}
              </Button>
            )}

            {!isWebRuntime && !isMobileRuntime && downloading && (
              <Button onClick={() => onOpenChange(false)}>{t('updateDialog.background')}</Button>
            )}

            {idleQueued && !installing && (
              <div className="flex items-center justify-end gap-3">
                <p className="text-sm text-muted-foreground text-end">
                  {idlePhase === 'counting'
                    ? t(idleSeconds === 1 ? 'updateDialog.idle.countingOne' : 'updateDialog.idle.counting', { seconds: idleSeconds })
                    : t('updateDialog.idle.waiting')}
                </p>
                <Button variant="outline" onClick={onCancelIdleInstall}>{t('updateDialog.actions.cancelIdleInstall')}</Button>
              </div>
            )}

            {offersIdleInstall && downloaded && !installing && !idleQueued && onInstallWhenIdle && (
              <Button
                variant="outline"
                onClick={() => {
                  void onInstallWhenIdle().then((queued) => { if (queued) onOpenChange(false); });
                }}
              >
                {t('updateDialog.actions.installWhenIdle')}
              </Button>
            )}

            {!isWebRuntime && !isMobileRuntime && downloaded && (installing || !idleQueued) && (
              <Button onClick={onRestart} disabled={installing} aria-busy={installing}>
                {installing ? <Spinner className="size-4" /> : <Icon name="restart" className="size-4" />}
                <StableLabel
                  value={t(installing ? 'updateDialog.status.restarting' : 'updateDialog.restart')}
                  variants={[t('updateDialog.status.restarting'), t('updateDialog.restart')]}
                />
              </Button>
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
              <Button variant="outline" onClick={() => onOpenChange(false)}>{t('dialog.common.actions.close')}</Button>
            )}

            {isWebRuntime && webUpdateState !== 'failed' && !webInstallBlocked && (
              <Button onClick={handleWebUpdate} disabled={needsNewerOpenCode || isWebUpdating} aria-busy={isWebUpdating}>
                {isWebUpdating ? <Spinner className="size-4" /> : <Icon name="download" className="size-4" />}
                <StableLabel
                  value={t(isWebUpdating ? 'updateDialog.status.updating' : 'updateDialog.actions.updateNow')}
                  variants={[t('updateDialog.status.updating'), t('updateDialog.actions.updateNow')]}
                />
              </Button>
            )}

          </div>
        </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
