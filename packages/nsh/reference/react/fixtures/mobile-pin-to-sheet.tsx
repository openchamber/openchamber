import { useLayoutEffect, useState } from "react";

import { MobilePinToSheet } from "@/apps/mobileSidebar/MobilePinToSheet";
import { closePinListRequest, useSidebarSectionsUiStore } from "@/components/session/sidebar/sections/sectionActions";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { DEFAULT_PIN_LIST, DEFAULT_SIDEBAR_SECTIONS, EMPTY_SIDEBAR_SECTION_FILTER } from "@/lib/sidebarSections";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";

import { mobilePinToSheetParts, mobilePinToSheetState } from "../../../src/ui/mobile-pin-to-sheet.states";
import type { MobilePinToSheetState } from "../../../src/ui/mobile-pin-to-sheet.states";

const buttonClass = "flex h-8 self-start items-center px-2 text-[13.5px] leading-5";

function PinToSheet({ state }: { state: MobilePinToSheetState }) {
  const { t } = useI18n();
  const [current, setCurrent] = useState(state.current);
  const request = useSidebarSectionsUiStore((store) => store.pinToRequest);
  const pending = useSidebarSectionsUiStore((store) => store.pinListRequest);
  const open = () => useSidebarSectionsUiStore.setState({
    pinToRequest: { current, pin: (listId) => setCurrent(listId ?? DEFAULT_PIN_LIST), unpin: () => setCurrent(null) },
  });
  useLayoutEffect(() => {
    if (state.open) open();
  }, [state.open]);
  useLayoutEffect(() => {
    const root = document.getElementById("mobile-overlay-root");
    if (!root || !request) return;
    const overlay = root.querySelector('[role="dialog"]');
    const sheet = overlay?.firstElementChild;
    if (!overlay || !sheet) return;
    const [header, content] = sheet.children;
    overlay.setAttribute("data-testid", "panel-overlay");
    sheet.setAttribute("data-testid", "panel-sheet");
    header.setAttribute("data-testid", "panel-header");
    header.querySelector("h2")?.setAttribute("data-testid", "panel-title");
    header.querySelector("button")?.setAttribute("data-testid", "panel-close");
    content.setAttribute("data-testid", "panel-content");
    const buttons = content.querySelectorAll("button");
    mobilePinToSheetParts({ ...state, current: request.current }).forEach((part, index) => {
      const id = `${state.id}-${part}`;
      buttons[index]?.setAttribute("data-testid", id);
      buttons[index]?.parentElement?.setAttribute("data-testid", `${id}-row`);
    });
  }, [request, state]);

  return (
    <>
      {request ? null : pending ? (
        <button type="button" className={buttonClass} data-testid={`${state.id}-create`} onClick={() => {
          closePinListRequest();
          pending.pin("created");
        }}>{t("sessions.sidebar.pinTo.newListCreate")}</button>
      ) : (
        <button type="button" className={buttonClass} data-testid={`${state.id}-open`} onClick={open}>
          {t("sessions.sidebar.pinTo.label")}
        </button>
      )}
      <MobilePinToSheet />
    </>
  );
}

export function MobilePinToSheetFixture() {
  const params = new URLSearchParams(location.search);
  const state = mobilePinToSheetState(params.get("state") ?? (location.hash.slice(1) || params.get("unit")));
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const display = useSessionDisplayStore.getState();
    const ui = useSidebarSectionsUiStore.getState();
    useSessionDisplayStore.setState({
      pinLists: [...state.pinLists],
      sections: [
        ...DEFAULT_SIDEBAR_SECTIONS,
        ...Array.from({ length: state.customSectionCount }, (_, index) => ({
          kind: "custom" as const,
          id: `section-${index + 1}`,
          name: `Section ${index + 1}`,
          grouping: "time" as const,
          filter: EMPTY_SIDEBAR_SECTION_FILTER,
          claims: true,
          hideWhenEmpty: true,
        })),
      ],
    });
    useSidebarSectionsUiStore.setState({
      pinListRequest: null,
      pinToRequest: null,
    });
    if (useI18nStore.getState().locale === state.locale) setReady(true);
    else void useI18nStore.getState().setLocale(state.locale).then(setReady);
    return () => {
      useSessionDisplayStore.setState({ pinLists: display.pinLists, sections: display.sections });
      useSidebarSectionsUiStore.setState({ pinToRequest: ui.pinToRequest, pinListRequest: ui.pinListRequest });
    };
  }, [state]);

  return (
    <I18nProvider>
      <div style={{ width: "100vw", height: "100vh" }}>
        <div dir={state.direction} data-testid={state.id} className="flex h-full flex-col" style={{ width: state.width, maxWidth: "100%" }}>
          <div id="mobile-overlay-root" />
          {ready ? <PinToSheet state={state} /> : null}
        </div>
      </div>
    </I18nProvider>
  );
}
