import React from 'react';
import {
  GUEST_BLOCK_HEIGHT_DEFAULT,
  GUEST_BLOCK_HEIGHT_MAX,
  type GuestToolCall,
  type GuestToolFrame,
} from '@openchamber/sdk';

import { useChatTranscriptDirectory } from '@/components/chat/chatColumnSession';
import type { GuestToolFrameBinding } from '@/components/layout/inlineFrameSurface';
import { LazyMachinePluginPaneWithOwnFallback, LazyPluginPaneWithOwnFallback } from '@/components/layout/LazyPluginPane';
import { useToolFrameVisibility } from '@/hooks/useToolFrameVisibility';
import { guestMay } from '@/lib/guests/capabilities';
import { useMachineGuest } from '@/lib/guests/machine-store';
import { useGuestsStore } from '@/lib/guests/store';
import { useI18n } from '@/lib/i18n';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { createMeasuredHeights } from '@/lib/measuredHeights';
import { machinePluginOf, pluginModeFromId } from '@/lib/surfaces/modes';

export const TOOL_FRAME_MOUNT_MARGIN = '200px 0px';
export const TOOL_FRAME_KEEP_MARGIN = '600px 0px';
export const TOOL_HEIGHTS_STORAGE_KEY = 'openchamber.extension-tool-heights.v1';

const MIN_HEIGHT = 24;

const toolHeights = createMeasuredHeights(TOOL_HEIGHTS_STORAGE_KEY);

const clampHeight = (height: number): number => (
  Math.min(GUEST_BLOCK_HEIGHT_MAX, Math.max(MIN_HEIGHT, Math.round(height)))
);

class ToolFrameErrorBoundary extends React.Component<
  { resetKey: string; fallback: React.ReactNode; onError?: () => void; children: React.ReactNode },
  { hasError: boolean; resetKey: string }
> {
  state = { hasError: false, resetKey: this.props.resetKey };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  static getDerivedStateFromProps(props: { resetKey: string }, state: { resetKey: string }) {
    return props.resetKey !== state.resetKey ? { hasError: false, resetKey: props.resetKey } : null;
  }

  componentDidCatch() {
    this.props.onError?.();
  }

  render() {
    return this.state.hasError ? this.props.fallback : this.props.children;
  }
}

function ToolFrameUnavailable() {
  const { t } = useI18n();
  return <div className="px-3 py-2 typography-meta text-muted-foreground">{t('contextPanel.plugin.blockLoadFailed')}</div>;
}

export interface ToolExtensionFrameProps {
  guestId: string;
  frame: GuestToolFrame;
  messageId: string;
  partId: string;
  callKey: string;
  payload: GuestToolCall;
  onLoadError?: () => void;
  fallback?: React.ReactNode;
}

export function ToolExtensionFrame({
  guestId,
  frame,
  messageId,
  partId,
  callKey,
  payload,
  onLoadError,
  fallback = null,
}: ToolExtensionFrameProps) {
  const transcriptDirectory = useChatTranscriptDirectory();
  const nodeId = nodeIdOfLocation(transcriptDirectory);
  const remoteGuestId = nodeId ? machinePluginOf(pluginModeFromId(guestId))?.guestId ?? guestId : guestId;
  const localGuest = useGuestsStore((state) => (
    nodeId === null ? state.guests.find((entry) => entry.id === guestId) ?? null : null
  ));
  const remoteGuest = useMachineGuest(nodeId ?? '', remoteGuestId);
  const guest = nodeId === null ? localGuest : remoteGuest;
  const allowed = guestMay(guest, 'toolFrames');

  const heightKey = React.useMemo(
    () => JSON.stringify([transcriptDirectory, messageId, partId]),
    [messageId, partId, transcriptDirectory],
  );
  const defaultHeight = frame.height ?? GUEST_BLOCK_HEIGHT_DEFAULT;
  const [measured, setMeasured] = React.useState(() => ({
    key: heightKey,
    height: toolHeights.get(heightKey) ?? clampHeight(defaultHeight),
  }));
  const height = measured.key === heightKey
    ? measured.height
    : toolHeights.get(heightKey) ?? clampHeight(defaultHeight);
  const handleResize = React.useCallback((next: number) => {
    const clamped = clampHeight(next);
    toolHeights.set(heightKey, clamped);
    setMeasured((current) => (current.key === heightKey && current.height === clamped ? current : { key: heightKey, height: clamped }));
  }, [heightKey]);

  const boxRef = React.useRef<HTMLDivElement>(null);
  const onScreen = useToolFrameVisibility(boxRef, allowed, TOOL_FRAME_MOUNT_MARGIN, TOOL_FRAME_KEEP_MARGIN);

  const binding = React.useMemo<GuestToolFrameBinding>(() => ({
    entry: frame.entry,
    callKey,
    payload,
  }), [callKey, frame.entry, payload]);

  if (!allowed) {
    return <>{fallback}</>;
  }

  return (
    <div ref={boxRef} className="oc-box w-full overflow-hidden" style={{ height, padding: 0 }}>
      {onScreen ? (
        <ToolFrameErrorBoundary resetKey={`${guestId}:${frame.entry}:${callKey}`} fallback={<ToolFrameUnavailable />} onError={onLoadError}>
          <React.Suspense fallback={null}>
            {nodeId
              ? <LazyMachinePluginPaneWithOwnFallback nodeId={nodeId} guestId={remoteGuestId} panelOpen={false} tool={binding} onLoadError={onLoadError} onResize={handleResize} />
              : <LazyPluginPaneWithOwnFallback mode={pluginModeFromId(guestId)} surface="tool" tool={binding} onLoadError={onLoadError} onResize={handleResize} />}
          </React.Suspense>
        </ToolFrameErrorBoundary>
      ) : null}
    </div>
  );
}
