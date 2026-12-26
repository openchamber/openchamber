import { cleanup, host, platform, signal, Text, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { ContextMenu } from "../../src/ui/context-menu";
import { MenuAvailability } from "../../src/ui/dropdown-menu/menu-availability";
import { ZoneMoveMenuItems } from "../../src/ui/zone-move-menu-items";
import {
  zoneMoveMenuItemsStates,
  zoneMoveMenuPopupWidth,
  zoneMoveMenuTriggerKey,
} from "../../src/ui/zone-move-menu-items.states";
import type { ZoneMoveMenuItemsState } from "../../src/ui/zone-move-menu-items.states";
import { probe } from "../probe";

function ZoneMoveMenuItemsFixture({ state }: { state: ZoneMoveMenuItemsState }) {
  const { id, direction, width, mode, placement, isContextWindow } = state;
  const open = signal(state.open);
  const { contextSurfaceZones, contextPanelByDirectory, contextZoneReturnStack, moveContextSurfaceToZone } = useUIStore.getState();
  cleanup(() => useUIStore.setState({ contextSurfaceZones, contextPanelByDirectory, contextZoneReturnStack, moveContextSurfaceToZone }));
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  useUIStore.setState({
    contextSurfaceZones: placement,
    contextPanelByDirectory: {},
    moveContextSurfaceToZone: (nextMode, zone) => {
      probe(`move:${nextMode}:${zone}`)();
      moveContextSurfaceToZone(nextMode, zone);
    },
  });
  if (state.locale !== "en") void showLocale(state.locale);
  return (
    <View
      testID="fixture"
      class="h-[280px] self-start items-start bg-background p-4 text-foreground antialiased"
      style={{ width, direction }}
    >
      {locale() === state.locale ? (
        <ContextMenu
          open={open()}
          onOpenChange={open.set}
          popupClass={`w-[${zoneMoveMenuPopupWidth(state)}px]`}
          triggerFocusable
          triggerTestID={`${id}-trigger`}
          triggerClass="px-2 py-1"
          trigger={<Text>{t(zoneMoveMenuTriggerKey)}</Text>}
        >
          <MenuAvailability reason={state.disabled ? t("common.unavailable") : null}>
            <ZoneMoveMenuItems testID={id} mode={mode} isContextWindow={isContextWindow} />
          </MenuAvailability>
        </ContextMenu>
      ) : null}
    </View>
  );
}

export const zoneMoveMenuItemsFixtures = zoneMoveMenuItemsStates.map((state) => [
  state.id,
  () => <ZoneMoveMenuItemsFixture state={state} />,
] as const);
