import * as React from "react";

import { Icon } from "@/components/icon/Icon";
import { SettingsPageLayout } from "@/components/sections/shared/SettingsPageLayout";
import { SettingsScrollbarTopClearanceContext } from "@/components/sections/shared/settingsScrollbarClearance";
import { I18nProvider } from "@/lib/i18n";
import { getSettingsSaveState, reportSettingsSaveState, subscribeToSettingsSaveState } from "@/lib/persistence";

import { settingsPageLayoutMobileStates, settingsPageLayoutStates } from "../../../src/ui/settings-page-layout.states";
import type { SettingsPageLayoutState } from "../../../src/ui/settings-page-layout.states";

const bodyStyle = { margin: 0, fontSize: 14, lineHeight: "20px" };

function StateFrame({ state }: { state: SettingsPageLayoutState }) {
  const { id, width, height, direction, body, titleLeading, titleAccessory, headerEnd, elementTitle, elementDescription, scrollbarTopClearance } = state;
  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ width, height, display: "flex", flexDirection: "column" }}>
      <SettingsScrollbarTopClearanceContext.Provider value={scrollbarTopClearance ?? 0}>
        <SettingsPageLayout
          {...state.props}
          title={elementTitle ? (
            <h2 data-testid={`${id}-custom-title`} style={{ margin: 0, fontSize: 15, lineHeight: "20px", fontWeight: 600 }}>Custom heading</h2>
          ) : state.props.title}
          description={elementDescription ? (
            <p data-testid={`${id}-custom-description`} className="text-muted-foreground" style={{ margin: 0, fontSize: 12, lineHeight: "16px" }}>Custom description</p>
          ) : state.props.description}
          titleLeading={titleLeading ? <span data-testid={`${id}-leading`} style={{ display: "contents" }}><Icon name="palette" className="size-4" /></span> : undefined}
          titleAccessory={titleAccessory ? <span data-testid={`${id}-accessory`} className="text-muted-foreground" style={{ fontSize: 12, lineHeight: "16px" }}>{titleAccessory}</span> : undefined}
          headerEnd={headerEnd ? <span data-testid={`${id}-action`} style={{ fontSize: 12.5, lineHeight: "18px" }}>{headerEnd}</span> : undefined}
        >
          <p data-testid={`${id}-body`} style={bodyStyle}>{body}</p>
        </SettingsPageLayout>
      </SettingsScrollbarTopClearanceContext.Provider>
    </div>
  );
}

function Control({ testID, label, onPress }: { testID: string; label: string; onPress: () => void }) {
  return (
    <button type="button" data-testid={testID} onClick={onPress} style={{ all: "unset", fontSize: 12, lineHeight: "16px" }}>
      {label}
    </button>
  );
}

function useHeldSaveState(initial: "saving" | "saved" | "error") {
  const wanted = React.useRef(initial);
  React.useLayoutEffect(() => {
    reportSettingsSaveState(wanted.current);
    return subscribeToSettingsSaveState(() => {
      if (wanted.current === "error" && getSettingsSaveState() === "idle") reportSettingsSaveState("error");
    });
  }, []);
  return (next: "saving" | "saved" | "error") => {
    wanted.current = next;
    reportSettingsSaveState(next);
  };
}

function Tagger() {
  React.useLayoutEffect(() => {
    const tag = () => {
      for (const state of [...settingsPageLayoutStates, ...settingsPageLayoutMobileStates]) {
        const frame = document.querySelector(`[data-testid="${state.id}-frame"]`);
        if (!frame) continue;
        frame.querySelector(".overlay-scrollbar-container")?.setAttribute("data-testid", state.id);
        const content = frame.querySelector(".overlay-scrollbar-container > div");
        content?.setAttribute("data-testid", `${state.id}-content`);
        const heading = frame.querySelector("h1");
        heading?.setAttribute("data-testid", `${state.id}-title`);
        if (state.titleLeading || state.titleAccessory) heading?.parentElement?.setAttribute("data-testid", `${state.id}-title-row`);
        if (state.props.namedBySidebar) {
          if (state.headerEnd) content?.querySelector(":scope > .mb-6")?.setAttribute("data-testid", `${state.id}-header-end`);
          else content?.querySelector(":scope > .sticky")?.setAttribute("data-testid", `${state.id}-save-status-bar`);
        } else {
          const header = content?.firstElementChild;
          if (header && header.getAttribute("data-testid") !== `${state.id}-body`) {
            header.setAttribute("data-testid", `${state.id}-header`);
            header.lastElementChild?.setAttribute("data-testid", `${state.id}-header-end`);
            const description = header.firstElementChild?.querySelector(":scope > p:not([data-testid])");
            description?.setAttribute("data-testid", `${state.id}-description`);
          }
        }
        const status = frame.querySelector("[aria-live]");
        status?.setAttribute("data-testid", `${state.id}-save-status`);
        const kind = status?.getAttribute("aria-live") === "assertive" ? "error" : "saving";
        status?.querySelector("span")?.setAttribute("data-testid", `${state.id}-save-status-${kind}-label`);
        status?.querySelector("svg")?.setAttribute("data-testid", `${state.id}-save-status-${kind}-icon`);
      }
    };
    tag();
    const observer = new MutationObserver(() => {
      observer.disconnect();
      tag();
      observer.observe(document.body, { childList: true, subtree: true });
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return null;
}

export function SettingsPageLayoutFixture() {
  const report = useHeldSaveState("error");
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        <div style={{ display: "flex", flexDirection: "row", gap: 12 }}>
          <Control testID="settings-page-layout-report-saving" label="Saving" onPress={() => report("saving")} />
          <Control testID="settings-page-layout-report-saved" label="Saved" onPress={() => report("saved")} />
          <Control testID="settings-page-layout-report-error" label="Error" onPress={() => report("error")} />
        </div>
        {settingsPageLayoutStates.map((state) => (
          <StateFrame key={state.id} state={state} />
        ))}
      </div>
      <Tagger />
    </I18nProvider>
  );
}

export function SettingsPageLayoutMobileFixture() {
  window.__OPENCHAMBER_SURFACE__ = "mobile";
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {settingsPageLayoutMobileStates.map((state) => (
          <StateFrame key={state.id} state={state} />
        ))}
      </div>
      <Tagger />
    </I18nProvider>
  );
}
