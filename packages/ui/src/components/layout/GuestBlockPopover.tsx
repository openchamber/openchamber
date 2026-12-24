import React from 'react';
import { GUEST_BLOCK_HEIGHT_DEFAULT, type GuestBlockCall } from '@openchamber/sdk';

import { ChatColumnIdentityContext } from '@/components/chat/chatColumnSession';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { useGuestInWindow } from '@/lib/guests/machine-store';
import { useGuestBlockPopoverActivation } from '@/hooks/useGuestBlockPopoverActivation';
import { getGuestPopoverController, positionGuestPopover } from '@/lib/guests/popovers';
import { useGuestBlockPopoverStore, type GuestBlockPopoverTarget } from '@/lib/guests/block-popover';
import { useI18n } from '@/lib/i18n';
import { isMobileSurfaceRuntime } from '@/lib/runtimeSurface';
import { machinePluginOf, pluginModeFromId } from '@/lib/surfaces/modes';

import { GuestPopover } from './GuestPopover';
import { GuestPopoverSheet } from './GuestPopoverSheet';
import { LazyMachinePluginPaneWithOwnFallback, LazyPluginPaneWithOwnFallback } from './LazyPluginPane';

const WIDTH = 520;
const WIDTH_MIN = 160;
const WIDTH_MAX = 640;
const FRAME_HEIGHT_MIN = 24;
const FRAME_HEIGHT_MAX = 480;
const ROW_HEIGHT = 36;
const BORDER = 2;

const clampFrameHeight = (height: number) => Math.min(FRAME_HEIGHT_MAX, Math.max(FRAME_HEIGHT_MIN, Math.round(height)));

const viewportPosition = (anchor: HTMLElement, height: number) => {
  const rect = anchor.getBoundingClientRect();
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  return positionGuestPopover({
    anchor: { x: rect.left, y: rect.top, width: rect.width, height: rect.height },
    width: Math.min(WIDTH_MAX, Math.max(WIDTH_MIN, WIDTH)),
    height,
    side: 'bottom',
    align: 'start',
    direction: getComputedStyle(anchor).direction === 'rtl' ? 'rtl' : 'ltr',
    frame: { left: 0, top: 0, ...viewport, clientWidth: viewport.width, clientHeight: viewport.height },
    viewport,
  });
};

const noop = () => {};

const BlockOverlay: React.FC<{ request: GuestBlockPopoverTarget & { key: number } }> = ({ request }) => {
  const { t } = useI18n();
  const guest = useGuestInWindow(request.guestId);
  const label = guest ? `${guest.name}: ${t('contextPanel.plugin.blockPopover')}` : t('contextPanel.plugin.blockPopover');
  const [frameHeight, setFrameHeight] = React.useState(() => clampFrameHeight(request.block.height ?? GUEST_BLOCK_HEIGHT_DEFAULT));
  const sheet = isMobileSurfaceRuntime();
  const { anchor, chat, key, link } = request;
  const pinned = { pinnedDirectory: chat.directory ?? undefined, pinnedSessionId: chat.sessionId ?? undefined };
  const rowHeight = link ? ROW_HEIGHT : 0;

  const position = React.useMemo(() => (sheet ? null : viewportPosition(anchor, frameHeight + rowHeight + BORDER)), [anchor, frameHeight, rowHeight, sheet]);
  const { activation, retire } = useGuestBlockPopoverActivation(anchor, key, !sheet && !position);

  const call = React.useMemo<GuestBlockCall>(() => ({ name: request.block.name, args: request.args, answered: null, placement: 'popover' }), [request.args, request.block.name]);
  const pane = React.useMemo(() => ({ call, entry: request.block.entry }), [call, request.block.entry]);
  const onResize = React.useCallback((height: number) => setFrameHeight(clampFrameHeight(height)), []);
  const isActive = React.useCallback(() => getGuestPopoverController(document).authorize(activation), [activation]);
  const machine = machinePluginOf(pluginModeFromId(request.guestId));

  const content = (
    <div className="flex h-full w-full flex-col">
      <div className="min-h-0 w-full flex-1 overflow-hidden" style={{ height: frameHeight }}>
        <ErrorBoundary fallback={<div className="px-3 py-2 typography-meta text-muted-foreground">{t('contextPanel.plugin.blockLoadFailed')}</div>}>
          <React.Suspense fallback={null}>
            <ChatColumnIdentityContext.Provider value={chat.columnId}>
              {machine
                ? <LazyMachinePluginPaneWithOwnFallback {...pinned} nodeId={machine.nodeId} guestId={machine.guestId} panelOpen={false} block={pane} onResize={onResize} onPopoverClosed={retire} />
                : <LazyPluginPaneWithOwnFallback {...pinned} mode={pluginModeFromId(request.guestId)} surface="block" block={pane} onResize={onResize} isActive={isActive} onPopoverClosed={(event) => retire(event.reason)} />}
            </ChatColumnIdentityContext.Provider>
          </React.Suspense>
        </ErrorBoundary>
      </div>
      {link ? (
        <div className="flex shrink-0 items-center gap-2 border-t border-border px-2" style={{ height: ROW_HEIGHT }}>
          <span className="typography-meta min-w-0 flex-1 truncate text-muted-foreground" dir="ltr" title={link.url}>{link.url}</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              retire('closed');
              link.open();
            }}
          >
            <Icon name="external-link" className="size-3.5" />
            {t('contextPanel.plugin.blockPopover.openLink')}
          </Button>
        </div>
      ) : null}
    </div>
  );

  if (sheet) {
    return (
      <GuestPopoverSheet height={frameHeight + rowHeight} label={label} ownerFrame={anchor} onClose={() => retire('outside')}>
        {content}
      </GuestPopoverSheet>
    );
  }
  if (!position) return null;
  return (
    <GuestPopover position={position} focused label={label} ownerFrame={anchor} onClose={retire} onEnter={noop} onLeave={noop} onOutsideHover={noop}>
      {content}
    </GuestPopover>
  );
};

export const GuestBlockPopover: React.FC = () => {
  const request = useGuestBlockPopoverStore((state) => state.request);
  return request ? <BlockOverlay key={request.key} request={request} /> : null;
};
