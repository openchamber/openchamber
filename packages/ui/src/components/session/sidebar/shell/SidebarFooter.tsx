import React from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Icon } from "@/components/icon/Icon";
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';
import { useDesktopRemoteHostActive } from '@/hooks/useDesktopRemoteHostActive';
import { DesktopInstanceMenu } from '@/components/desktop/DesktopInstanceMenu';
import { TooltipLabelWithShortcut } from '@/components/ui/action-toolbar';
import { formatShortcutForDisplay, getEffectiveShortcutCombo } from '@/lib/shortcuts';
import { useUIStore } from '@/stores/useUIStore';
import { useUpdateStore } from '@/stores/useUpdateStore';
import { updateProgressPercent } from '@/components/ui/updateProgress';
import { useShallow } from 'zustand/react/shallow';
import { Spinner } from '@/components/ui/spinner';
import { StableLabel } from '@/components/ui/StableLabel';

type Props = {
  onOpenSettings: () => void;
  onOpenUpdate: () => void;
  showRuntimeButtons?: boolean;
  showUpdateButton?: boolean;
};

const footerButtonClassName = 'inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:text-foreground oc-control-focus outline-none';

function UpdateIndicator({ label, open }: { label: string; open: () => void }) {
  const { t } = useI18n();
  const state = useUpdateStore(useShallow((s) => ({
    transfer: s.runtimeType === 'desktop' && s.transfer?.version === s.info?.version ? s.transfer : null,
    downloading: s.downloading, progress: s.progress, ready: s.downloaded, deferred: s.info?.deferred,
    phase: s.idlePhase, remaining: s.idleRemainingMs, cancel: s.cancelIdleInstall,
    error: s.error, installing: s.installing,
  })));
  const counting = state.phase === 'counting';
  const waiting = state.phase === 'waiting';
  const busy = state.installing || state.phase === 'installing';
  const downloading = state.downloading || state.transfer?.status === 'downloading';
  const progress = state.transfer?.progress ?? state.progress;
  const failed = state.transfer?.status === 'failed' || state.error;
  const value = counting ? t('common.duration.secondsCompact', { seconds: Math.ceil(state.remaining / 1000) })
    : downloading && progress?.total ? `${updateProgressPercent(progress)}%` : null;
  const widestValue = counting ? t('common.duration.secondsCompact', { seconds: 30 }) : '100%';
  const tone = failed ? 'text-[var(--status-error)]' : state.ready && !waiting && !counting ? 'text-[var(--status-success)]' : 'text-[var(--status-info)]';
  const fraction = counting ? Math.min(1, Math.max(0, state.remaining / 30000)) : updateProgressPercent(progress) / 100;
  const hint = busy ? t('updateDialog.status.restarting') : counting ? t('updateDialog.restartIn', { time: value ?? '' })
    : waiting ? t('updateDialog.waiting') : downloading ? t('updateDialog.status.downloading')
    : failed ? t('updateDialog.error.updateFailed') : state.ready ? t('updateDialog.ready') : label;
  return <>
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" onClick={open} aria-label={`${hint}${downloading && value ? ` ${value}` : ''}`}
          className={cn(footerButtonClassName, 'w-auto min-w-6 max-w-[55%] shrink-0 gap-1.5 px-1 typography-meta tabular-nums [&_svg]:shrink-0')}>
          {busy || (downloading && !value) ? <Spinner className={cn('size-4', tone)} /> : value ? <>
            <svg className={cn('size-4 -rotate-90', tone)} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <circle cx="8" cy="8" r="6" opacity=".22" />
              <circle cx="8" cy="8" r="6" pathLength="1" strokeDasharray={`${fraction} 1`} />
            </svg><StableLabel value={value} variants={[widestValue]} />
          </> : <Icon name={waiting ? 'time' : failed ? 'alert' : state.ready ? 'check' : 'download'} className={cn('size-4', tone)} />}
          {!value && <span className="truncate">{hint}</span>}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">{hint}{state.ready && state.deferred && !waiting && !counting && !busy && <p>{t('updateDialog.deferred')}</p>}</TooltipContent>
    </Tooltip>
    {counting && <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" className={cn(footerButtonClassName, 'shrink-0')} onClick={state.cancel} aria-label={t('updateDialog.cancelRestart')}>
          <Icon name="close" className="size-4" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">{t('updateDialog.cancelRestart')}</TooltipContent>
    </Tooltip>}
  </>;
}

export function SidebarFooter({
  onOpenSettings,
  onOpenUpdate,
  showRuntimeButtons = true,
  showUpdateButton = true,
}: Props): React.ReactNode {
  const { t } = useI18n();
  const shortcutOverrides = useUIStore((state) => state.shortcutOverrides);
  const isDesktopRemote = useDesktopRemoteHostActive();

  if (!showRuntimeButtons && !showUpdateButton) {
    return null;
  }

  const updateLabel = isDesktopRemote ? t('sessions.sidebar.footer.actions.updateApp') : t('sessions.sidebar.footer.actions.update');

  return (
    <div className="flex shrink-0 items-center justify-start gap-1 px-2.5 py-2">
      {showRuntimeButtons ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button type="button" onClick={onOpenSettings} className={footerButtonClassName} aria-label={t('sessions.sidebar.footer.actions.settings')}>
              <Icon name="settings-3" className="h-4 w-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={4}><TooltipLabelWithShortcut label={t('sessions.sidebar.footer.actions.settings')} shortcut={formatShortcutForDisplay(getEffectiveShortcutCombo('open_settings', shortcutOverrides), '')} /></TooltipContent>
        </Tooltip>
      ) : null}
      {showUpdateButton && <UpdateIndicator label={updateLabel} open={onOpenUpdate} />}
      {showRuntimeButtons ? (
        <DesktopInstanceMenu className="ms-auto inline-flex h-6 min-w-0 max-w-[12rem] items-center gap-1.5 rounded-md px-2 text-muted-foreground hover:text-foreground oc-control-focus outline-none" />
      ) : null}
    </div>
  );
}
