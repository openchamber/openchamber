import { useLayoutEffect, useState } from "react";
import { Popover } from "@base-ui/react/popover";
import { DirectionProvider } from "@base-ui/react/direction-provider";

import { PermissionAutoAcceptButton } from "@/components/chat/composer/ui/PermissionAutoAcceptButton";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";
import { nextPermissionMode } from "@/stores/utils/permissionAutoAccept";
import { UNASSIGNED_SHORTCUT } from "@/lib/shortcuts";

import { permissionAutoAcceptButtonStates, permissionButtonIds, permissionFixtureLocale } from "../../../src/ui/permission-auto-accept-button.states";
import { Tagger } from "./tag";

type State = (typeof permissionAutoAcceptButtonStates)[number];

function tag(root: HTMLElement) {
  const popup = root.querySelector('[data-slot="tooltip-content"][data-open]');
  for (const { id } of permissionAutoAcceptButtonStates) {
    const button = root.querySelector(`[data-testid="${id}-frame"] > button`);
    button?.setAttribute("data-testid", id);
    button?.querySelector("svg")?.setAttribute("data-testid", `${id}-icon`);
    if (button?.hasAttribute("data-popup-open")) popup?.setAttribute("data-testid", `${id}-tooltip`);
  }
}

function StateButton({ id, width, direction, props }: State) {
  const [mode, setMode] = useState(props.permissionMode);
  const activate = () => {
    if (props.isInteractive && !props.modesLock) setMode((current) => nextPermissionMode(current, true));
    if (id === permissionButtonIds.narrow) {
      useUIStore.setState({ shortcutOverrides: {} });
    }
    if (id === permissionButtonIds.vscode) {
      useUIStore.setState({ shortcutOverrides: { toggle_permission_auto_accept: "alt+j" } });
    }
  };
  return (
    <DirectionProvider direction={direction}>
      <div
        dir={direction}
        data-testid={`${id}-frame`}
        style={{ display: "flex", justifyContent: id === permissionButtonIds.pluginMissing ? "center" : "flex-start", width }}
      >
        <PermissionAutoAcceptButton {...props} permissionMode={mode} handlePermissionModeCycle={activate} />
      </div>
    </DirectionProvider>
  );
}

function States() {
  useLayoutEffect(() => {
    document.querySelector<HTMLButtonElement>(`[data-testid="${permissionButtonIds.pluginMissing}-frame"] > button`)?.focus();
  }, []);

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12, padding: "64px 16px 16px" }}>
      {permissionAutoAcceptButtonStates.map((state) => <StateButton key={state.id} {...state} />)}
      <Tagger apply={tag} />
    </div>
  );
}

export function PermissionAutoAcceptButtonFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const previous = useUIStore.getState().shortcutOverrides;
    useUIStore.setState({ shortcutOverrides: { toggle_permission_auto_accept: UNASSIGNED_SHORTCUT } });
    void useI18nStore.getState().setLocale(permissionFixtureLocale).then(setReady);
    return () => useUIStore.setState({ shortcutOverrides: previous });
  }, []);

  if (!ready) return null;
  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <Popover.Root>
          <Popover.Portal keepMounted container={document.getElementById("fixture")}>
            <States />
          </Popover.Portal>
        </Popover.Root>
      </TooltipProvider>
    </I18nProvider>
  );
}
