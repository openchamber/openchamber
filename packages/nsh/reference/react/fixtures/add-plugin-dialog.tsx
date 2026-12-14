import { useEffect, useMemo, useState } from "react";

import { AddPluginDialog } from "@/components/sections/plugins/AddPluginDialog";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { Toaster } from "@/components/ui/sonner";
import { PluginStoreContext } from "@/hooks/usePluginPageStore";
import { SettingsDirectoryContext } from "@/hooks/useSettingsDirectory";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { createPluginsStore } from "@/stores/usePluginsStore";

import { ADD_PLUGIN_DIALOG, addPluginDialogFrame, addPluginResult } from "../../../src/ui/add-plugin-dialog.states";
import type { AddPluginDialogFrame } from "../../../src/ui/add-plugin-dialog.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  const popup = root.querySelector('[data-slot="dialog-content"]');
  if (!popup) return;
  const set = (element: Element | null | undefined, part?: string) => {
    element?.setAttribute("data-testid", part ? `${ADD_PLUGIN_DIALOG}-${part}` : ADD_PLUGIN_DIALOG);
  };
  set(popup);
  set(root.querySelector('[data-slot="dialog-overlay"]'), "backdrop");

  const tabs = popup.querySelector('[role="tablist"]');
  set(tabs, "tabs-list");
  set(tabs?.parentElement, "tabs");
  tabs?.querySelectorAll("[data-sortable-tab-id]").forEach((wrapper) => {
    set(wrapper.querySelector('[role="tab"]'), `tabs-${wrapper.getAttribute("data-sortable-tab-id")}`);
  });

  set(popup.querySelector("#plugin-spec"), "spec");
  set(popup.querySelector("#plugin-filename"), "filename");
  const specGroup = popup.querySelector('[data-settings-item="plugins.spec"]');
  specGroup?.querySelectorAll("p").forEach((message) => {
    set(message, message.className.includes("--status-error") ? "spec-rejected" : "spec-required");
  });
  set(popup.querySelector('[data-settings-item="plugins.options"] p'), "options-invalid");
  set(popup.querySelector('[data-settings-item="plugins.content"] p'), "filename-invalid");
  for (const part of ["options", "content"]) {
    const field = popup.querySelector(`#plugin-${part}`);
    const wrapper = field?.parentElement?.parentElement;
    set(field, `${part}-field`);
    set(wrapper, part);
    set(wrapper?.querySelector('[role="separator"]'), `${part}-resize`);
  }

  popup.querySelectorAll('[role="radio"]').forEach((radio, index) => {
    const scope = index === 0 ? "user" : "project";
    set(radio, `radio-${scope}`);
    set(radio.parentElement, `scope-${scope}`);
  });
  const buttons = popup.querySelectorAll('[data-slot="dialog-footer"] button');
  set(buttons[0], "cancel");
  set(buttons[1], "submit");
  set(buttons[1]?.querySelector("svg"), "loading");
}

function PluginDialogFrame({ state }: { state: AddPluginDialogFrame }) {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(state.open);
  const { locale, setLocale, t } = useI18n();
  useEffect(() => {
    if (locale !== state.locale) void setLocale(state.locale);
  }, [locale, setLocale, state.locale]);
  const pageStore = useMemo(() => {
    const directory = () => state.directory ?? null;
    const store = createPluginsStore(directory, true);
    store.setState({
      createEntry: () => addPluginResult(state.outcome),
      createFile: () => addPluginResult(state.outcome),
    });
    return { store, directory };
  }, [state]);
  const ready = locale === state.locale;

  return (
    <div
      ref={setFrame}
      dir={state.direction}
      data-testid={ready ? `${state.id}-frame` : undefined}
      style={{ position: "relative", transform: "translateZ(0)", overflow: "hidden", width: state.width, height: state.height, padding: 16 }}
    >
      {frame && ready ? (
        <OverlayContainerContext.Provider value={frame}>
          <SettingsDirectoryContext.Provider value={state.directory}>
            <PluginStoreContext.Provider value={pageStore}>
              <Tagger apply={tag} />
              {!open ? (
                <Button data-testid={`${ADD_PLUGIN_DIALOG}-trigger`} onClick={() => setOpen(true)}>
                  {t("settings.plugins.dialog.add.title")}
                </Button>
              ) : null}
              <AddPluginDialog open={open} onOpenChange={setOpen} defaultScope={state.defaultScope} />
              <Toaster />
            </PluginStoreContext.Provider>
          </SettingsDirectoryContext.Provider>
        </OverlayContainerContext.Provider>
      ) : null}
    </div>
  );
}

export function AddPluginDialogFixture() {
  const params = new URLSearchParams(location.search);
  const state = addPluginDialogFrame(params.get("state") ?? (location.hash.slice(1) || params.get("unit") || undefined));
  return (
    <I18nProvider>
      <PluginDialogFrame key={state.id} state={state} />
    </I18nProvider>
  );
}
