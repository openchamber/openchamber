import { useLayoutEffect, useState } from "react";

import { MobileRowDisplayItems } from "@/apps/mobileSidebar/MobileRowDisplayItems";
import { Icon } from "@/components/icon/Icon";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { MenuDisabledReason } from "@/components/ui/menu-disabled-reason";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";
import { invalidateSettingsCache } from "@/lib/persistence";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useUIStore } from "@/stores/useUIStore";

import {
  mobileRowDisplayItemsState,
  mobileRowDisplayItemsStates,
  rowDisplayItems,
  rowDisplayMenuLabel,
} from "../../../src/ui/mobile-row-display-items.states";
import type { MobileRowDisplayItemsState } from "../../../src/ui/mobile-row-display-items.states";
import { Tagger } from "./tag";

function DisplayMenu({ state }: { state: MobileRowDisplayItemsState }) {
  const { t } = useI18n();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const { id } = state;
  const label = t(rowDisplayMenuLabel);
  const rows = state.sessionWorkEnabled ? rowDisplayItems : rowDisplayItems.slice(1);

  const tag = (root: HTMLElement) => {
    const popup = root.querySelector(`[data-testid="${id}-frame"] [data-slot="dropdown-menu-content"]`);
    const items = popup?.querySelectorAll(':scope > [data-slot="dropdown-menu-item"]');
    items?.forEach((item, index) => {
      const row = rows[index];
      if (!row) return;
      const testID = `${id}-${row[0]}`;
      item.setAttribute("data-testid", testID);
      item.querySelector(":scope > svg")?.setAttribute("data-testid", `${testID}-check`);
    });
  };

  return (
    <div
      data-slot="dialog-content"
      data-testid={`${id}-frame`}
      dir={state.direction}
      style={{ display: "flex", flexDirection: "column", alignItems: "center", width: state.width, height: 212 }}
    >
      <Tagger apply={tag} />
      <DropdownMenu defaultOpen={state.open}>
        <DropdownMenuTrigger asChild>
          <Button
            ref={setAnchor}
            type="button"
            variant="chip"
            size="sm"
            aria-label={label}
            title={label}
            data-testid={`${id}-trigger`}
            style={{ touchAction: "manipulation" }}
          >
            <Icon name="list-settings" className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        {anchor ? (
          <DropdownMenuContent anchor={anchor} align="center" style={{ width: state.width }}>
            <MenuDisabledReason.Provider value={state.disabled ? label : null}>
              <MobileRowDisplayItems />
            </MenuDisabledReason.Provider>
          </DropdownMenuContent>
        ) : null}
      </DropdownMenu>
    </div>
  );
}

export function MobileRowDisplayItemsFixture() {
  const params = new URLSearchParams(location.search);
  const state = mobileRowDisplayItemsState(params.get("state") ?? (location.hash.slice(1) || params.get("unit") || ""));
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const previousDisplay = useSessionDisplayStore.getState();
    const { sessionWorkEnabled } = useUIStore.getState();
    const fetch = window.fetch;
    window.fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : input.toString();
      if (url.includes("/api/config/settings")) {
        const request = new Request(input, init);
        if (request.method === "PUT") return Response.json(await request.json());
        return Response.json({});
      }
      return fetch(input, init);
    };
    invalidateSettingsCache();
    useSessionDisplayStore.setState(state.props);
    useUIStore.setState({ sessionWorkEnabled: state.sessionWorkEnabled });
    if (useI18nStore.getState().locale === state.locale) {
      setReady(true);
    } else {
      void useI18nStore.getState().setLocale(state.locale).then(setReady);
    }
    return () => {
      window.fetch = fetch;
      invalidateSettingsCache();
      useUIStore.setState({ sessionWorkEnabled });
      useSessionDisplayStore.setState(previousDisplay);
    };
  }, [state]);

  return (
    <I18nProvider>
      <div style={{ padding: 16 }}>
        {ready ? <DisplayMenu state={state} /> : null}
      </div>
    </I18nProvider>
  );
}

export const mobileRowDisplayItemsFixtures = mobileRowDisplayItemsStates.map(({ id }) =>
  [id, MobileRowDisplayItemsFixture] as const
);
