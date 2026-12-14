import { useLayoutEffect, useState } from "react";

import { NewPinListDialog } from "@/components/session/sidebar/sections/NewPinListDialog";
import { requestNewPinList, useSidebarSectionsUiStore } from "@/components/session/sidebar/sections/sectionActions";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { SIDEBAR_PIN_LISTS_MAX } from "@/lib/sidebarSections";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";

import { newPinListDialogState } from "../../../src/ui/new-pin-list-dialog.states";
import type { NewPinListDialogState } from "../../../src/ui/new-pin-list-dialog.states";
import { Tagger } from "./tag";

function Scenario({ state }: { state: NewPinListDialogState }) {
  const { t } = useI18n();
  const open = useSidebarSectionsUiStore((ui) => ui.pinListRequest !== null);
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const request = () => requestNewPinList(() => {});

  return (
    <div ref={setFrame} style={{ position: "relative", transform: "translateZ(0)", overflow: "hidden", width: "100vw", height: "100vh" }}>
      <div style={{ display: "flex", padding: 16 }}>
        <Button variant="outline" data-testid={open ? undefined : `${state.id}-open`} onClick={request}>
          {t("sessions.sidebar.pinTo.newList")}
        </Button>
      </div>
      {frame ? (
        <OverlayContainerContext.Provider value={frame}>
          <NewPinListDialog />
          <Tagger apply={(root) => {
            const popup = root.querySelector('[data-slot="dialog-content"]');
            if (!popup) return;
            popup.setAttribute("data-testid", state.id);
            root.querySelector('[data-slot="dialog-overlay"]')?.setAttribute("data-testid", `${state.id}-backdrop`);
            for (const part of ["header", "title", "description", "footer"]) {
              popup.querySelector(`[data-slot="dialog-${part}"]`)?.setAttribute("data-testid", `${state.id}-${part}`);
            }
            popup.querySelector("form")?.setAttribute("data-testid", `${state.id}-form`);
            popup.querySelector("label")?.setAttribute("data-testid", `${state.id}-label`);
            popup.querySelector("input")?.setAttribute("data-testid", `${state.id}-name`);
            const [cancel, create] = popup.querySelectorAll('[data-slot="dialog-footer"] button');
            cancel?.setAttribute("data-testid", `${state.id}-cancel`);
            create?.setAttribute("data-testid", `${state.id}-create`);
          }} />
        </OverlayContainerContext.Provider>
      ) : null}
    </div>
  );
}

export function NewPinListDialogFixture() {
  const [state] = useState(() => {
    const params = new URLSearchParams(location.search);
    return newPinListDialogState(params.get("state") ?? (location.hash.slice(1) || params.get("unit")));
  });
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const display = useSessionDisplayStore.getState();
    const previousSurface = window.__OPENCHAMBER_SURFACE__;
    const previousRequest = useSidebarSectionsUiStore.getState().pinListRequest;
    const lang = state.locale ?? "en";
    let active = true;
    window.__OPENCHAMBER_SURFACE__ = state.sheet ? "mobile" : "desktop";
    useSessionDisplayStore.setState({
      pinLists: state.atCapacity
        ? Array.from({ length: SIDEBAR_PIN_LISTS_MAX }, (_, index) => ({ id: `fixture-${index}`, name: `Fixture ${index}` }))
        : [],
      sections: display.sections.filter((section) => section.kind === "builtin"),
    });
    useSidebarSectionsUiStore.setState({ pinListRequest: state.closed ? null : { pin: () => {} } });
    if (useI18nStore.getState().locale === lang) setReady(true);
    else void useI18nStore.getState().setLocale(lang).then(() => {
      if (active) setReady(true);
    });
    return () => {
      active = false;
      window.__OPENCHAMBER_SURFACE__ = previousSurface;
      useSidebarSectionsUiStore.setState({ pinListRequest: previousRequest });
      useSessionDisplayStore.setState({ pinLists: display.pinLists, sections: display.sections });
    };
  }, [state]);

  return <I18nProvider>{ready ? <Scenario state={state} /> : null}</I18nProvider>;
}
