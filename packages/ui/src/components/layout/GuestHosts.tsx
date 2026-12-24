import React from 'react';

import { useGuestScopeSync } from '@/hooks/useGuestScopeSync';
import { useMachineGuestsSync } from '@/lib/guests/machine-store';
import { useGuestDialogStore } from '@/lib/guests/dialog-store';
import { useGuestModelPickStore } from '@/lib/guests/model-pick';
import { useGuestPageDirtyStore } from '@/lib/guests/page-dirty';
import { useGuestResolveHostStore } from '@/lib/guests/run-command';
import { useGuestActionHostStore } from '@/lib/guests/run-action';
import { useGuestBlockPopoverStore } from '@/lib/guests/block-popover';
import { pluginModeFromId } from '@/lib/surfaces/modes';
import { lazyWithChunkRecovery } from '@/lib/chunkLoadRecovery';
import { LazyMachinePluginPaneWithOwnFallback, LazyPluginPane } from './LazyPluginPane';
import { useMachineInvocations } from '@/lib/guests/machine-invocation';

const GuestAttachDialog = lazyWithChunkRecovery(() => import('./GuestAttachDialog').then((module) => ({ default: module.GuestAttachDialog })));

const GuestModelPicker = lazyWithChunkRecovery(() => import('./GuestModelPicker').then((module) => ({ default: module.GuestModelPicker })));

const GuestPageLeaveDialog = lazyWithChunkRecovery(() => import('./GuestPageLeaveDialog').then((module) => ({ default: module.GuestPageLeaveDialog })));

const GuestBlockPopover = lazyWithChunkRecovery(() => import('./GuestBlockPopover').then((module) => ({ default: module.GuestBlockPopover })));

const GuestScopeSync: React.FC = () => {
  useGuestScopeSync();
  useMachineGuestsSync();
  return null;
};

export const GuestHosts: React.FC = () => {
  const dialogRequest = useGuestDialogStore((state) => state.request);
  const closeDialog = useGuestDialogStore((state) => state.close);
  const resolveGuestId = useGuestResolveHostStore((state) => state.guestId);
  const actionRequests = useGuestActionHostStore((state) => state.requests);
  const machineRequests = useMachineInvocations((state) => state.requests);
  const pickingModel = useGuestModelPickStore((state) => Boolean(state.request));
  const confirmingPageLeave = useGuestPageDirtyStore((state) => Boolean(state.pendingLeave));
  const blockPopoverOpen = useGuestBlockPopoverStore((state) => Boolean(state.request));

  return (
    <>
      <GuestScopeSync />
      {blockPopoverOpen ? (
        <React.Suspense fallback={null}>
          <GuestBlockPopover />
        </React.Suspense>
      ) : null}
      {machineRequests.map((request) => (
        <div key={request.request.id} aria-hidden="true" inert className="pointer-events-none fixed top-0 -inset-s-[9999px] h-px w-px overflow-hidden">
          <React.Suspense fallback={null}>
            <LazyMachinePluginPaneWithOwnFallback nodeId={request.nodeId} guestId={request.guestId} panelOpen={false} invocation={request} />
          </React.Suspense>
        </div>
      ))}
      {actionRequests.map((request) => (
        <div key={request.id} aria-hidden="true" inert className="pointer-events-none fixed top-0 -inset-s-[9999px] h-px w-px overflow-hidden">
          <React.Suspense fallback={null}>
            <LazyPluginPane mode={pluginModeFromId(request.guestId)} surface="background" headless backgroundAction={request} />
          </React.Suspense>
        </div>
      ))}
      {dialogRequest ? (
        <React.Suspense fallback={null}>
          <GuestAttachDialog
            guestId={dialogRequest.guestId}
            item={dialogRequest.item}
            onOpenChange={(open) => {
              if (!open) closeDialog();
            }}
          />
        </React.Suspense>
      ) : null}
      {pickingModel ? (
        <React.Suspense fallback={null}>
          <GuestModelPicker />
        </React.Suspense>
      ) : null}
      {confirmingPageLeave ? (
        <React.Suspense fallback={null}>
          <GuestPageLeaveDialog />
        </React.Suspense>
      ) : null}
      {resolveGuestId ? (
        <div aria-hidden="true" className="pointer-events-none fixed top-0 -inset-s-[9999px] h-px w-px overflow-hidden">
          <React.Suspense fallback={null}>
            <LazyPluginPane mode={pluginModeFromId(resolveGuestId)} surface="panel" headless />
          </React.Suspense>
        </div>
      ) : null}
    </>
  );
};
