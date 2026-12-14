import * as React from "react";

import { SessionSidebarActivityHeader, SessionSidebarCaption, SessionSidebarDateHeading } from "@/components/session/sidebar/sessionSidebarHeaderPresentation";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { I18nContext } from "@/lib/i18n/react-context";
import { UNASSIGNED_SHORTCUT } from "@/lib/shortcuts";
import { useUIStore } from "@/stores/useUIStore";

import { ADD_PROJECT_BINDING, sessionSidebarHeaderPresentationStates } from "../../../src/ui/session-sidebar-header-presentation.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

type State = typeof sessionSidebarHeaderPresentationStates[number];

function HeaderState({ state }: { state: State }) {
  const i18n = useI18n();
  const [collapsed, setCollapsed] = React.useState(state.kind !== "date" && state.props.collapsed);

  if (state.kind === "date") {
    const heading = <SessionSidebarDateHeading {...state.props} />;
    return state.locale ? <I18nContext.Provider value={{ ...i18n, locale: state.locale }}>{heading}</I18nContext.Provider> : heading;
  }
  const onToggle = () => setCollapsed((value) => !value);
  const statusIndicator = state.status ? <span className="block size-1.5 rounded-full bg-status-success" /> : undefined;
  if (state.kind === "activity") {
    return (
      <SessionSidebarActivityHeader
        {...state.props}
        collapsed={collapsed}
        onToggle={onToggle}
        onNewChat={() => {}}
        statusIndicator={statusIndicator}
      />
    );
  }
  return <SessionSidebarCaption {...state.props} collapsed={collapsed} onToggle={onToggle} statusIndicator={statusIndicator} />;
}

function tag(root: HTMLElement) {
  for (const { id } of sessionSidebarHeaderPresentationStates) {
    const row = root.querySelector(`[data-testid="${id}-frame"] > div`);
    if (!row) continue;
    row.setAttribute("data-testid", id);
    const toggle = row.querySelector(":scope > button[data-row-drag]");
    const action = row.querySelector(":scope > button:not([data-row-drag])");
    toggle?.setAttribute("data-testid", `${id}-toggle`);
    toggle?.querySelector(":scope > span.rounded-full")?.setAttribute("data-testid", `${id}-preview`);
    toggle?.querySelector(":scope > svg:not([data-spinner])")?.setAttribute("data-testid", `${id}-chevron`);
    toggle?.querySelector("[data-spinner]")?.setAttribute("data-testid", `${id}-loading`);
    action?.setAttribute("data-testid", `${id}-action`);
    for (const [suffix, trigger] of [["tooltip", toggle], ["action-tooltip", action]] as const) {
      const popup = trigger?.getAttribute("aria-describedby");
      if (popup) document.getElementById(popup)?.setAttribute("data-testid", `${id}-${suffix}`);
    }
  }
}

function setShortcut(unassigned: boolean | undefined) {
  const { shortcutOverrides } = useUIStore.getState();
  const binding = unassigned ? UNASSIGNED_SHORTCUT : ADD_PROJECT_BINDING;
  if (shortcutOverrides.add_project !== binding) {
    useUIStore.setState({ shortcutOverrides: { ...shortcutOverrides, add_project: binding } });
  }
}

export function SessionSidebarActivityHeaderFixture() {
  React.useLayoutEffect(() => {
    const { shortcutOverrides } = useUIStore.getState();
    setShortcut(false);
    return () => useUIStore.setState({ shortcutOverrides });
  }, []);

  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <Tagger apply={tag} />
        <PortalsInFixture />
        <div className="flex flex-col items-start gap-2.5 bg-background px-8 pb-4 pt-12 text-foreground antialiased">
          {sessionSidebarHeaderPresentationStates.map((state) => (
            <div
              key={state.id}
              dir={state.direction}
              data-testid={`${state.id}-frame`}
              style={{ width: state.width }}
              onMouseEnter={() => setShortcut(state.unassigned)}
              onFocusCapture={() => setShortcut(state.unassigned)}
            >
              <HeaderState state={state} />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
