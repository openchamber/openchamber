import React from 'react';
import { GUEST_STATUS_SECTION_HEIGHT_DEFAULT, clampStatusSectionHeight } from '@openchamber/sdk';

import { GuestIcon } from '@/components/layout/GuestRailIcon';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { guestPackageIconSrc, resolveGuestIconName } from '@/lib/guests/icon';
import { machineIconSrc, type MachineGuest } from '@/lib/guests/machine-store';
import { useI18n } from '@/lib/i18n';
import { getRuntimeUrlResolver } from '@/lib/runtime-url';
import { machinePluginOf, pluginModeFromId } from '@/lib/surfaces/modes';
import type { GuestStatusControlBinding } from '@/lib/guests/status-controls';
import { useUIStore } from '@/stores/useUIStore';
import { WorkStatusCollapsibleSection } from './WorkStatusPrimitives';
import { StatusHeaderControls } from './StatusHeaderControls';
import { GuestStatusViewBody } from './WorkStatusGuestView';
import { useReportWorkStatusPresence } from './presenceContext';
import { extensionSectionId } from './sections';
import { LazyMachinePluginPaneWithOwnFallback, LazyPluginPaneWithOwnFallback } from '@/components/layout/LazyPluginPane';

const rememberedHeights = new Map<string, number>();

type SectionProps = {
  guest: MachineGuest;
  directory: string | null;
  sessionId: string | null;
};

export const WorkStatusExtensionSection: React.FC<SectionProps> = (props) => {
  const { guest, directory, sessionId } = props;
  const sectionId = extensionSectionId(guest.id);
  const visible = !guest.statusRequiresProject || Boolean(directory);
  useReportWorkStatusPresence(sectionId, visible);
  if (!visible) return null;

  const sourceKey = guest.statusSource
    ? JSON.stringify([guest.id, guest.storageId, guest.version, guest.revision, guest.statusSource.path, directory, sessionId])
    : undefined;
  return <ExtensionSectionContent key={sourceKey} {...props} sectionId={sectionId} />;
};

const ExtensionSectionContent: React.FC<SectionProps & { sectionId: string }> = ({ guest, directory, sessionId, sectionId }) => {
  const { t } = useI18n();
  const machine = machinePluginOf(pluginModeFromId(guest.id));
  const defaultExpanded = guest.statusDefaultExpanded ?? true;
  const storedExpanded = useUIStore(React.useCallback((state) => state.workStatusExpandedSections[sectionId], [sectionId]));
  const expanded = storedExpanded ?? defaultExpanded;
  const heightKey = `${guest.id}@${guest.version ?? ''}`;
  const [height, setHeight] = React.useState(() => (
    rememberedHeights.get(heightKey) ?? clampStatusSectionHeight(guest.statusHeight ?? GUEST_STATUS_SECTION_HEIGHT_DEFAULT)
  ));
  const handleResize = React.useCallback((next: number) => {
    const clamped = clampStatusSectionHeight(next);
    rememberedHeights.set(heightKey, clamped);
    setHeight((current) => (current === clamped ? current : clamped));
  }, [heightKey]);
  const iconSrc = machine ? machineIconSrc(guest, guest.icon) : guestPackageIconSrc(guest.id, guest.icon, getRuntimeUrlResolver().authenticatedAsset);
  const [statusControls, setStatusControls] = React.useState<GuestStatusControlBinding | null>(null);
  const summaryScope = JSON.stringify([guest.id, guest.storageId, guest.version, guest.revision, guest.statusSource?.path ?? guest.statusEntry ?? null, directory, sessionId]);
  const [summaryState, setSummaryState] = React.useState<{ scope: string; text: string | undefined }>({ scope: summaryScope, text: undefined });
  if (summaryState.scope !== summaryScope) {
    setSummaryState({ scope: summaryScope, text: undefined });
  }
  const summary = summaryState.scope === summaryScope ? summaryState.text : undefined;
  const rememberSummary = React.useCallback((text: string | undefined) => {
    if (useUIStore.getState().workStatusExpandedSections[sectionId] ?? defaultExpanded) {
      setSummaryState((current) => (
        current.scope === summaryScope && current.text === text
          ? current
          : { scope: summaryScope, text }
      ));
    }
  }, [defaultExpanded, sectionId, summaryScope]);
  const actionLayout = statusControls && statusControls.controls.length >= 3 ? 'below' : 'inline';

  return (
    <WorkStatusCollapsibleSection
      id={sectionId}
      title={guest.statusTitle ?? guest.name}
      iconNode={<GuestIcon icon={resolveGuestIconName(guest.icon)} iconSrc={iconSrc} className="size-[0.8125rem] shrink-0 text-muted-foreground" />}
      defaultExpanded={defaultExpanded}
      summary={expanded ? undefined : summary}
      actionLayout={actionLayout}
      action={expanded && statusControls ? (
        <StatusHeaderControls
          controls={statusControls.controls}
          layout={actionLayout}
          onActivate={(id, value) => statusControls.dispatch(value === undefined ? { id } : { id, value })}
        />
      ) : undefined}
    >
      {guest.statusSource ? (
        <div data-guest-status-body={guest.id}>
          <ErrorBoundary fallback={<div className="px-1 text-xs text-muted-foreground">{t('contextPanel.plugin.loadFailed')}</div>}>
            <GuestStatusViewBody
              guestId={machine ? machine.guestId : guest.id}
              machineNodeId={machine?.nodeId ?? null}
              source={guest.statusSource}
              directory={directory}
              sessionId={sessionId}
              onStatusControls={setStatusControls}
              onSummary={rememberSummary}
            />
          </ErrorBoundary>
        </div>
      ) : (
        <div data-guest-status-body={guest.id} className="mx-1 overflow-hidden rounded-md" style={{ height }}>
          <ErrorBoundary fallback={<div className="px-1 text-xs text-muted-foreground">{t('contextPanel.plugin.loadFailed')}</div>}>
            <React.Suspense fallback={null}>
              {machine ? (
                <LazyMachinePluginPaneWithOwnFallback
                  nodeId={machine.nodeId}
                  guestId={machine.guestId}
                  panelOpen
                  surface="status"
                  statusDirectory={directory}
                  statusSessionId={sessionId}
                  onResize={handleResize}
                  onStatusControls={setStatusControls}
                  onStatusSummary={rememberSummary}
                />
              ) : (
                <LazyPluginPaneWithOwnFallback
                  mode={pluginModeFromId(guest.id)}
                  surface="status"
                  item={null}
                  onResize={handleResize}
                  statusDirectory={directory}
                  statusSessionId={sessionId}
                  onStatusControls={setStatusControls}
                  onStatusSummary={rememberSummary}
                />
              )}
            </React.Suspense>
          </ErrorBoundary>
        </div>
      )}
    </WorkStatusCollapsibleSection>
  );
};
