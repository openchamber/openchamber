import { host, platform, signal, View } from "nsh";

import { enabledGuestSurfaces } from "@/lib/guests/surfaces";
import { useUIStore } from "@/stores/useUIStore";

import { showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { ContextRailSurfacesDialog } from "../../src/ui/context-rail-surfaces-dialog";
import { contextRailSurfacesDialogStates } from "../../src/ui/context-rail-surfaces-dialog.states";
import type { ContextRailSurfacesDialogState } from "../../src/ui/context-rail-surfaces-dialog.states";
import { probe } from "../probe";

function RailDialogFrame({ state }: { state: ContextRailSurfacesDialogState }) {
  const open = signal(state.props.open);
  const ready = signal(state.locale === "en");
  const guests = enabledGuestSurfaces(state.guests, (path) => path);
  const actions = useUIStore.getState();
  useUIStore.setState({
    contextRailOrder: [...state.order],
    contextRailHiddenSurfaces: [...state.hidden],
    agentWorkflowFeatureAvailable: state.workflowsAvailable,
    setContextRailOrder: (next) => {
      actions.setContextRailOrder(next);
      probe("reorder")();
      probe(`order:${next.join(",")}`)();
    },
    setContextRailSurfaceVisible: (id, visible) => {
      actions.setContextRailSurfaceVisible(id, visible);
      probe(`visibility:${id}:${visible}`)();
    },
    setContextRailHiddenSurfaces: (ids) => {
      actions.setContextRailHiddenSurfaces(ids);
      probe(`hidden:${ids.join(",")}`)();
    },
  });
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  if (!ready()) void showLocale(state.locale).then((loaded) => ready.set(loaded));
  const change = (next: boolean) => {
    open.set(next);
    probe(next ? "open" : "close")();
  };

  return (
    <View testID="fixture" class="self-start bg-background text-foreground antialiased" style={{ width: state.width, height: state.height, direction: state.direction }}>
      {ready() ? (
        <>
          <View class="items-start p-4" accessibilityElementsHidden={open()}>
            <Button testID={`${state.id}-trigger`} label={t("contextRail.configure.open")} onPress={() => change(true)} />
          </View>
          <ContextRailSurfacesDialog testID={state.id} open={open()} onOpenChange={change} guestSurfaces={guests} sheet={state.phone} />
        </>
      ) : null}
    </View>
  );
}

export const contextRailSurfacesDialogFixtures = contextRailSurfacesDialogStates.map(
  (state) => [state.id, () => <RailDialogFrame state={state} />] as const,
);
