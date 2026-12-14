import { useEffect, useState } from "react";
import { GuestHosts } from "@/components/layout/GuestHosts";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { useGuestDialogStore } from "@/lib/guests/dialog-store";
import { useGuestModelPickStore } from "@/lib/guests/model-pick";
import { useGuestActionHostStore } from "@/lib/guests/run-action";
import { useGuestResolveHostStore } from "@/lib/guests/run-command";
import { useI18n, useI18nStore } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useConfigStore } from "@/stores/useConfigStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncContext, SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { guestHostProviders, guestHostsControls, guestHostsStateID, guestHostsStates, guestHostsVariants } from "../../../src/ui/guest-hosts.states";
import type { GuestHostsStateID } from "../../../src/ui/guest-hosts.states";
import type { GuestHostsProps } from "../../../src/ui/guest-hosts";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const BASE = "guest-hosts-base";
const DIRECTORY = "/fixture";

function createSyncFixture() {
  const childStores = new ChildStoreManager();
  const runtimeKey = getRuntimeKey();
  return {
    childStores,
    runtimeKey,
    messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
    sdk: opencodeClient.getSdkClient(),
    directory: DIRECTORY,
    currentDirectory: { get: () => DIRECTORY, subscribe: () => () => {} },
  };
}

function GuestHostsFrame({ initial }: { initial: GuestHostsStateID }) {
  const { t } = useI18n();
  const [stateID, setStateID] = useState<GuestHostsStateID>(BASE);
  const [sync] = useState(() => {
    useConfigStore.setState({ providers: guestHostProviders });
    return createSyncFixture();
  });
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const active = guestHostsStates[stateID];
  const props: GuestHostsProps = active.props;
  const dialogOpen = useGuestDialogStore((state) => state.request !== null);
  const pickerOpen = useGuestModelPickStore((state) => state.request !== null);
  const frameID = (props.dialogRequest && !dialogOpen) || (props.modelPickRequest && !pickerOpen)
    ? BASE : stateID;
  const frame = guestHostsStates[frameID];

  useEffect(() => () => {
    useGuestActionHostStore.setState({ requests: [] });
    useGuestResolveHostStore.setState({ guestId: null });
    useGuestDialogStore.getState().close();
    useGuestModelPickStore.setState({ request: null, loadFailed: false });
    sync.messageLoader.dispose();
  }, [sync]);

  useEffect(() => {
    if (initial !== BASE) void activate(initial, "ltr", setStateID);
  }, [initial]);

  return (
    <SyncRuntimeContext.Provider value={sync}>
      <SyncContext.Provider value={sync}>
        <div ref={setContainer} dir={frame.direction} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          <div dir="ltr" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8 }}>
            {guestHostsControls.map((control) => (
              <Button
                key={control.id}
                data-testid={control.id}
                size="sm"
                variant="ghost"
                disabled={control.next === frameID}
                onClick={() => void activate(control.next, frame.direction, setStateID)}
              >{t(control.label)}</Button>
            ))}
          </div>
          <div data-testid={`${frameID}-frame`} style={{ width: frame.width }}>
            <div data-testid={frameID} style={{ display: "flex", alignItems: "center", height: 1 }}>
              {container && (
                <OverlayContainerContext.Provider value={container}>
                  <GuestHosts />
                </OverlayContainerContext.Provider>
              )}
            </div>
          </div>
          <Tagger apply={(root) => {
            const offscreen = root.querySelector(`[data-testid="${frameID}"]`)?.querySelectorAll(':scope > div[aria-hidden="true"]');
            const command = props.resolveGuestId;
            props.actionRequests?.forEach((request, index) => {
              offscreen?.[index]?.setAttribute("data-testid", `guest-hosts-action-${request.id}`);
            });
            if (command) offscreen?.[props.actionRequests?.length ?? 0]?.setAttribute("data-testid", `guest-hosts-resolve-${command}`);
          }} />
        </div>
      </SyncContext.Provider>
    </SyncRuntimeContext.Provider>
  );
}

async function activate(next: GuestHostsStateID, direction: "ltr" | "rtl", setStateID: (id: GuestHostsStateID) => void) {
  const state = guestHostsStates[next];
  const nextProps: GuestHostsProps = state.props;
  if (state.direction !== direction) {
    await useI18nStore.getState().setLocale(state.direction === "rtl" ? "ar" : "en");
  }
  useGuestActionHostStore.setState({ requests: [...(nextProps.actionRequests ?? [])] });
  useGuestResolveHostStore.setState({ guestId: nextProps.resolveGuestId ?? null });
  useGuestDialogStore.setState({ request: nextProps.dialogRequest ?? null });
  const request = nextProps.modelPickRequest;
  useGuestModelPickStore.setState({
    request: request ? {
      ...request,
      settle: (model) => {
        useGuestModelPickStore.setState({ request: null });
        request.settle(model);
        if (state.direction === "rtl") void useI18nStore.getState().setLocale("en");
      },
    } : null,
    loadFailed: nextProps.modelPickLoadFailed ?? false,
  });
  setStateID(next);
}

export function GuestHostsFixture() {
  return <LogoProviders><GuestHostsFrame initial={guestHostsStateID(new URLSearchParams(location.search).get("state"))} /></LogoProviders>;
}

export const guestHostsFixtureVariants = guestHostsVariants.map((initial) => (
  [initial, () => <LogoProviders><GuestHostsFrame initial={initial} /></LogoProviders>] as const
));
