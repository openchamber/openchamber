import React from 'react';
import { EMPTY_GUEST_CONNECTION, type GuestBlockCall, type HostReadyContext } from '@openchamber/sdk';

import { useChatSessionSelection, useChatTranscriptDirectory } from '@/components/chat/chatColumnSession';
import { Button } from '@/components/ui/button';
import { useThemeSystem } from '@/contexts/useThemeSystem';
import { useEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { useMachineGuestFrame } from '@/hooks/useMachineGuestFrame';
import { useMachinePage } from '@/hooks/useMachinePage';
import { usePreviewFramesIsolated } from '@/hooks/usePreviewFramesIsolated';
import { guestSessionModelId, toGuestSessionSnapshot } from '@/lib/guests/host-bridge';
import { useHostDevice } from '@/lib/guests/useHostDevice';
import type { MachineInvocation } from '@/lib/guests/machine-invocation';
import type { GuestStatusControlBinding } from '@/lib/guests/status-controls';
import type { GuestStatusSummaryHandler } from '@/lib/guests/status-summary';
import { useHostTheme } from '@/lib/guests/useHostTheme';
import { useGuestStatusSummary } from '@/hooks/useGuestStatusSummary';
import { useI18n } from '@/lib/i18n';
import { machinePathOf, nodeIdOfLocation } from '@/lib/locations/location';
import { isNodeUnreachable, useNodeMark } from '@/lib/locations/nodes-store';
import { machinePluginMode, pluginIdFromMode } from '@/lib/surfaces/modes';
import { cn } from '@/lib/utils';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSessionStatus } from '@/sync/sync-context';

import { usePanelItem } from './usePanelItem';

type MachinePluginPaneProps = {
  nodeId: string;
  guestId: string;
  panelOpen: boolean;
  surface?: 'panel' | 'status';
  invocation?: MachineInvocation;
  block?: { call: GuestBlockCall; entry: string; answer?: (text: string) => Promise<void> };
  onResize?: (height: number) => void;
  onPopoverClosed?: (reason: 'closed' | 'escape') => void;
  statusDirectory?: string | null;
  statusSessionId?: string | null;
  onStatusControls?: (binding: GuestStatusControlBinding | null) => void;
  onStatusSummary?: GuestStatusSummaryHandler;
  pinnedDirectory?: string;
  pinnedSessionId?: string;
};

const NO_SETTINGS: HostReadyContext['settings'] = {};
const NO_FEATURES: HostReadyContext['features'] = {};

export const MachinePluginPane: React.FC<MachinePluginPaneProps> = ({
  nodeId, guestId, panelOpen, surface = 'panel', invocation, block, onResize, onPopoverClosed,
  statusDirectory, statusSessionId, onStatusControls, onStatusSummary, pinnedDirectory, pinnedSessionId,
}) => {
  const { t, locale } = useI18n();
  const { currentTheme } = useThemeSystem();
  const mark = useNodeMark(nodeId);
  const offline = isNodeUnreachable(mark);
  const isolated = usePreviewFramesIsolated();
  const { guest, key, html, failed, tookKeyboard, retry, drop, closeForKeyboard } = useMachinePage(nodeId, guestId, offline, isolated, invocation?.entry ?? block?.entry, surface);
  const theme = useHostTheme();
  const device = useHostDevice();
  const windowFolder = useEffectiveDirectory() ?? null;
  const transcriptFolder = useChatTranscriptDirectory();
  const boundToAction = invocation === undefined && (pinnedDirectory !== undefined || pinnedSessionId !== undefined);
  const folder = invocation?.directory ?? pinnedDirectory ?? (
    block ? transcriptFolder
      : surface === 'status' && statusDirectory !== undefined ? statusDirectory
        : windowFolder
  );
  const hasFolder = folder !== null && folder !== '';
  const here = surface === 'status' && !hasFolder ? true : nodeIdOfLocation(folder) === nodeId;
  const bindingKey = boundToAction ? JSON.stringify([pinnedDirectory ?? null, pinnedSessionId ?? null]) : null;
  const { item: panelItem, postItem } = usePanelItem({
    guestId: pluginIdFromMode(machinePluginMode(nodeId, guestId)),
    guest,
    directory: folder ?? undefined,
    surface: block ? 'block' : surface,
    headless: Boolean(invocation),
    itemProp: undefined,
    panelOpen,
    bindingKey,
  });
  const { sessionId: selectedSession } = useChatSessionSelection();
  const sessionId = invocation
    ? invocation.sessionId
    : surface === 'status' && statusSessionId !== undefined
      ? statusSessionId
      : pinnedSessionId !== undefined ? pinnedSessionId : selectedSession;
  const item = panelItem && 'sessionId' in panelItem && panelItem.sessionId !== sessionId ? null : panelItem;
  const session = useGlobalSessionsStore((state) => (sessionId ? state.entityById.get(sessionId) : undefined));
  const status = useSessionStatus(sessionId ?? '', session?.directory);
  const busy = status?.type === 'busy' || status?.type === 'retry';
  const { hasStatusSummary, statusScope } = useGuestStatusSummary(onStatusSummary, folder ?? undefined, sessionId);
  const statusFeatures = React.useMemo<NonNullable<HostReadyContext['features']>>(() => {
    if (surface !== 'status') return NO_FEATURES;
    const features: NonNullable<HostReadyContext['features']> = {};
    if (onStatusControls) features.statusControls = true;
    if (hasStatusSummary) features.statusSummary = true;
    return features;
  }, [hasStatusSummary, onStatusControls, surface]);
  const ready = React.useMemo<HostReadyContext | null>(() => {
    if (!here) return null;
    const context: HostReadyContext = {
      theme,
      locale,
      device,
      directory: hasFolder ? machinePathOf(folder) : null,
      session: session && nodeIdOfLocation(session.directory) === nodeId
        ? toGuestSessionSnapshot({ id: session.id, title: session.title, busy, model: guestSessionModelId(session.model), agent: session.agent })
        : null,
      surface: invocation?.request.type === 'action' ? 'background' : block ? 'block' : surface,
      block: block?.call,
      connection: EMPTY_GUEST_CONNECTION,
      settings: NO_SETTINGS,
      item,
      features: statusFeatures,
    };
    if (hasStatusSummary) context.statusScope = statusScope;
    return context;
  }, [block, busy, device, folder, hasFolder, hasStatusSummary, here, invocation, item, locale, nodeId, session, statusFeatures, statusScope, surface, theme]);

  const { iframeRef, pushState, dialog } = useMachineGuestFrame({
    nodeId, guestId, invocation, page: html, isolated, ready, postItem,
    answerBlock: block?.answer, resize: onResize, onKeyboardTaken: closeForKeyboard,
    popoverBlock: block?.call.placement === 'popover' ? block.call.name : null, closePopoverBlock: onPopoverClosed,
    onStatusControls, onStatusSummary,
  });
  const loadedRef = React.useRef<Window | null>(null);
  const onLoad = () => {
    const frame = iframeRef.current?.contentWindow;
    if (!frame || loadedRef.current === frame) drop();
    else {
      loadedRef.current = frame;
      pushState();
    }
  };

  const unreachable = t('chat.chatInput.machines.unavailableShort', { machine: mark?.name ?? '' });
  const waiting = block && offline ? unreachable : t('common.loading');
  const loadFailed = failed && !(block && offline);

  return (
    <div className="relative h-full w-full">
      {dialog}
      {guest && isolated && html !== null ? (
        <iframe
          ref={iframeRef}
          key={key}
          title={guest.name}
          srcDoc={html}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          style={{ colorScheme: currentTheme.metadata.variant === 'dark' ? 'dark' : 'light' }}
          className={cn('h-full w-full min-h-0 min-w-0 overflow-hidden border-0', block ? 'bg-transparent' : 'bg-[var(--surface-background)]')}
          onLoad={onLoad}
        />
      ) : (
        <div className="flex h-full items-center justify-center gap-3 px-6 text-sm text-muted-foreground">
          {isolated === false ? t('contextPanel.browser.unsafeWebView') : tookKeyboard ? t('contextPanel.plugin.tookKeyboard') : loadFailed ? t(block ? 'contextPanel.plugin.blockLoadFailed' : 'contextPanel.plugin.loadFailed') : waiting}
          {loadFailed ? <Button type="button" variant="outline" size="sm" onClick={retry}>{t('terminalView.actions.tryAgain')}</Button> : null}
        </div>
      )}
      {block ? null : <div
        role="status"
        aria-hidden={!offline}
        className={cn(
          'pointer-events-none absolute inset-0 flex items-end justify-center p-4 transition-opacity duration-200 motion-reduce:transition-none',
          offline ? 'bg-[var(--surface-background)]/70 opacity-100' : 'opacity-0',
        )}
      >
        <span className="rounded-md bg-[var(--surface-elevated)] px-3 py-1.5 text-sm text-foreground shadow-[var(--oc-elevation-tooltip)] forced-colors:border">
          {unreachable}
        </span>
      </div>}
    </div>
  );
};
