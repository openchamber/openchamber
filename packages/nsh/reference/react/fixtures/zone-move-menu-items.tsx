import "./zone-move-menu-items-role";

import { DirectionProvider } from "@base-ui/react/direction-provider";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { ZoneMoveMenuItems } from "@/components/layout/ZoneMoveMenuItems";
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu";
import { MenuAvailability } from "@/components/ui/menu-availability";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import {
  zoneMoveMenuItemsStates,
  zoneMoveMenuPopupWidth,
  zoneMoveMenuTriggerKey,
} from "../../../src/ui/zone-move-menu-items.states";
import type { ZoneMoveMenuItemsState } from "../../../src/ui/zone-move-menu-items.states";

function ZoneMoveMenu({ state }: { state: ZoneMoveMenuItemsState }) {
  const { t } = useI18n();
  const anchor = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const tagItems = () => {
      const popup = document.querySelector(`[data-testid="${state.id}-menu"]`);
      if (!popup) return;
      for (const row of popup.querySelectorAll('[role="menuitem"]')) {
        const icon = row.querySelector("svg use")?.getAttribute("href");
        const zone = icon?.replace("#oc-layout-", "");
        if (zone) row.setAttribute("data-testid", `${state.id}-${zone === "center" ? "bottom" : zone}`);
      }
    };
    tagItems();
    const observer = new MutationObserver(tagItems);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [state.id]);
  useEffect(() => {
    const target = anchor.current;
    if (!state.open || !target) return;
    const rect = target.getBoundingClientRect();
    target.dispatchEvent(new MouseEvent("contextmenu", {
      bubbles: true, cancelable: true, button: 2, clientX: rect.left + rect.width / 2, clientY: rect.bottom,
    }));
  }, [state.open]);

  return (
    <ContextMenu>
      <ContextMenuTrigger ref={anchor} tabIndex={0} data-testid={`${state.id}-trigger`} className="px-2 py-1">
        {t(zoneMoveMenuTriggerKey)}
      </ContextMenuTrigger>
      <ContextMenuContent data-testid={`${state.id}-menu`} dir={state.direction} style={{ width: zoneMoveMenuPopupWidth(state) }}>
        <MenuAvailability reason={state.disabled ? t("common.unavailable") : null}>
          <ZoneMoveMenuItems mode={state.mode} />
        </MenuAvailability>
      </ContextMenuContent>
    </ContextMenu>
  );
}

function ZoneMoveMenuItemsFixture({ state }: { state: ZoneMoveMenuItemsState }) {
  const locale = useI18nStore((current) => current.locale);
  const [seeded, setSeeded] = useState(false);
  useLayoutEffect(() => {
    const { contextSurfaceZones, contextPanelByDirectory, contextZoneReturnStack } = useUIStore.getState();
    useUIStore.setState({ contextSurfaceZones: state.placement, contextPanelByDirectory: {} });
    setSeeded(true);
    return () => useUIStore.setState({ contextSurfaceZones, contextPanelByDirectory, contextZoneReturnStack });
  }, [state]);
  useEffect(() => {
    void useI18nStore.getState().setLocale(state.locale);
  }, [state.locale]);

  return (
    <I18nProvider>
      <div
        data-slot="dialog-content"
        dir={state.direction}
        style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", width: state.width, height: 280, padding: 16 }}
      >
        <DirectionProvider direction={state.direction}>
          {seeded && locale === state.locale ? <ZoneMoveMenu state={state} /> : null}
        </DirectionProvider>
      </div>
    </I18nProvider>
  );
}

export const zoneMoveMenuItemsFixtures = zoneMoveMenuItemsStates.map((state) => [
  state.id,
  () => <ZoneMoveMenuItemsFixture state={state} />,
] as const);
