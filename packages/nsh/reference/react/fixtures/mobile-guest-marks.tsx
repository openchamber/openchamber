import { useLayoutEffect, useRef, useState } from "react";

import { MobileToaster } from "@/apps/MobileToaster";
import { MobileGuestMarks } from "@/apps/mobileSidebar/MobileGuestMarks";
import { useGuestsStore } from "@/lib/guests/store";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";
import { connectMobileWorkspaceOpener } from "@/lib/mobileWorkspaceTabs";

import { mobileGuestMarksStates } from "../../../src/ui/mobile-guest-marks.states";
import type { MobileGuestMarksState } from "../../../src/ui/mobile-guest-marks.states";
import { Tagger } from "./tag";

const markerStyle = { position: "absolute", insetInlineStart: 0, top: 0, width: 1, height: 1 } as const;

function tag(root: HTMLElement) {
  for (const state of mobileGuestMarksStates) {
    root.querySelectorAll(`[data-testid="${state.id}"] [data-guest-mark]`).forEach((mark) => {
      mark.setAttribute("data-testid", `${state.id}-${mark.getAttribute("data-guest-mark") ?? ""}`);
    });
  }
  root.querySelectorAll("[data-sonner-toast]").forEach((item, index) => {
    const id = `toast-${index + 1}`;
    item.setAttribute("data-testid", id);
    item.querySelector("[data-icon]")?.setAttribute("data-testid", `${id}-icon`);
    item.querySelector("[data-title]")?.setAttribute("data-testid", `${id}-title`);
    item.querySelector("[data-close-button]")?.setAttribute("data-testid", `${id}-close`);
  });
}

export function MobileGuestMarksFixture() {
  const [rowOpened, setRowOpened] = useState(false);
  const [workspaceOpened, setWorkspaceOpened] = useState(false);
  const [urlOpened, setUrlOpened] = useState(false);
  const [focusAfter, setFocusAfter] = useState(false);
  const disconnect = useRef<(() => void) | undefined>(undefined);

  useLayoutEffect(() => {
    const previousSurface = window.__OPENCHAMBER_SURFACE__;
    const previousOpen = window.open;
    const { locale, dictionary } = useI18nStore.getState();
    const { guests } = useGuestsStore.getState();
    window.__OPENCHAMBER_SURFACE__ = "mobile";
    window.open = () => {
      setUrlOpened(true);
      return null;
    };
    useI18nStore.setState({ locale: "fr", dictionary: french });
    return () => {
      disconnect.current?.();
      window.__OPENCHAMBER_SURFACE__ = previousSurface;
      window.open = previousOpen;
      useGuestsStore.setState({ guests });
      useI18nStore.setState({ locale, dictionary });
    };
  }, []);

  const preparePress = (state: MobileGuestMarksState) => {
    useGuestsStore.setState({
      guests: state.marks.filter((mark) => state.phonePanelGuestIds?.includes(mark.guestId) || mark.guestId === "desktop").map((mark) => ({
        id: mark.guestId,
        name: mark.guestName,
        icon: mark.icon,
        entry: "panel/index.html",
        entryMobile: state.phonePanelGuestIds?.includes(mark.guestId) ? true : undefined,
        capabilities: { requested: [], granted: [] },
      })),
    });
    disconnect.current?.();
    disconnect.current = state.workspaceAvailable ? connectMobileWorkspaceOpener(() => setWorkspaceOpened(true)) : undefined;
  };

  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        <div data-testid="mobile-guest-marks-before" tabIndex={0} style={{ width: 12, height: 12, outline: "none" }} />
        {mobileGuestMarksStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
            <div data-testid={state.id} style={{ display: "flex", alignItems: "center", gap: 6 }} onClickCapture={() => preparePress(state)}>
              <MobileGuestMarks marks={state.marks} onOpenRow={() => setRowOpened(true)} />
            </div>
          </div>
        ))}
        <div
          data-testid="mobile-guest-marks-after"
          tabIndex={0}
          style={{ width: 12, height: 12, outline: "none" }}
          onFocus={() => setFocusAfter(true)}
          onBlur={() => setFocusAfter(false)}
        />
        {focusAfter && <span data-testid="mobile-guest-marks-after-focused" style={markerStyle} />}
        {rowOpened && <span data-testid="mobile-guest-marks-row-opened" style={markerStyle} />}
        {workspaceOpened && <span data-testid="mobile-guest-marks-workspace-opened" style={markerStyle} />}
        {urlOpened && <span data-testid="mobile-guest-marks-url-opened" style={markerStyle} />}
      </div>
      <MobileToaster />
      <Tagger apply={tag} />
    </I18nProvider>
  );
}
