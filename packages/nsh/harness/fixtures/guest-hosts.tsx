import { cleanup, host, platform, signal, View } from "nsh";

import { pluginIdFromMode } from "@/lib/surfaces/modes";
import { useConfigStore } from "@/stores/useConfigStore";

import { showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { GuestHosts } from "../../src/ui/guest-hosts";
import { guestHostProviders, guestHostsControls, guestHostsStateID, guestHostsStates, guestHostsVariants } from "../../src/ui/guest-hosts.states";
import type { GuestHostsStateID } from "../../src/ui/guest-hosts.states";
import type { GuestHostsProps } from "../../src/ui/guest-hosts";
import { setPluginPaneHost } from "../../src/ui/plugin-pane-host";
import { probe } from "../probe";

function probePanes() {
  setPluginPaneHost(({ mode, backgroundAction }) => {
    const pane = `${pluginIdFromMode(mode)}:${backgroundAction?.id ?? "resolver"}`;
    probe(`guest-hosts-pane-opened:${pane}`)();
    cleanup(probe(`guest-hosts-pane-closed:${pane}`));
    return { frame: () => ({ src: "", status: "loading", retry: () => {} }), guestActive: () => true, bridge: {} };
  });
}

function fixture(initial: GuestHostsStateID) {
  probePanes();
  useConfigStore.setState({ providers: guestHostProviders });
  const id = signal<GuestHostsStateID>(guestHostsStates[initial].direction === "rtl" ? "guest-hosts-base" : initial);
  const active = () => guestHostsStates[id()];
  const props = (): GuestHostsProps => active().props;
  const activate = async (next: GuestHostsStateID) => {
    if (active().direction !== guestHostsStates[next].direction) {
      await showLocale(guestHostsStates[next].direction === "rtl" ? "ar" : "en");
    }
    id.set(next);
  };
  if (initial !== id()) void activate(initial);
  const closeDialog = () => {
    probe("guest-hosts-dialog-closed")();
    void activate("guest-hosts-base");
  };
  const modelPickRequest = () => {
    const request = props().modelPickRequest;
    if (!request) return null;
    return {
      ...request,
      settle: (model: Parameters<typeof request.settle>[0]) => {
        request.settle(model);
        probe(`guest-hosts-picker-settled:${model ? `${model.providerID}:${model.modelID}` : "null"}`)();
        void activate("guest-hosts-base");
      },
    };
  };
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground" style={{ direction: active().direction }}>
      <View class="items-start gap-2" style={{ direction: "ltr" }}>
        {guestHostsControls.map((control) => (
          <Button
            testID={control.id}
            size="sm"
            variant="ghost"
            label={t(control.label)}
            disabled={control.next === id()}
            onPress={() => {
              probe(control.id)();
              void activate(control.next);
            }}
          />
        ))}
      </View>
      <View testID={`${id()}-frame`} style={{ width: active().width, direction: active().direction }}>
        <View testID={id()} class="h-px flex-row items-center">
          <GuestHosts
            scopePaths={props().scopePaths}
            actionRequests={props().actionRequests}
            resolveGuestId={props().resolveGuestId}
            dialogRequest={props().dialogRequest}
            closeDialog={closeDialog}
            modelPickRequest={modelPickRequest()}
            modelPickLoadFailed={props().modelPickLoadFailed}
            modelPicker={props().modelPicker}
          />
        </View>
      </View>
    </View>
  );
}

export function GuestHostsFixture() {
  return fixture(guestHostsStateID(host.params.state));
}

export const guestHostsFixtureVariants = guestHostsVariants.map((state) => [state, () => fixture(state)] as const);
