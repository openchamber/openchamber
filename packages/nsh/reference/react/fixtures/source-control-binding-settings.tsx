import { useLayoutEffect, useState } from "react";

import { RepositoryConfigurationDialog } from "@/components/sections/openchamber/SourceControlBindingSettings";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import type { RuntimeAPIs } from "@/lib/api/types";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import { createWebAPIs } from "../../../../web/src/api/index";
import { repositoryConfigurationState } from "../../../src/ui/source-control-binding-settings.states";

type State = ReturnType<typeof repositoryConfigurationState>;

function referenceApis(): RuntimeAPIs {
  const web = createWebAPIs();
  return {
    ...web,
    sourceControl: {
      ...web.sourceControl,
      repositoryBinding: async () => ({
        status: "missing",
        repository: { repositoryId: "example", configRevision: "initial", bare: false, remotes: [] },
        revision: 0,
        binding: null,
      }),
    },
  };
}

function DialogFrame({ state }: { state: State }) {
  const { id, width, height, props } = state;
  const { direction, locale, t } = useI18n();
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(props.open);
  const [apis] = useState(referenceApis);

  useLayoutEffect(() => {
    const previousSurface = window.__OPENCHAMBER_SURFACE__;
    window.__OPENCHAMBER_SURFACE__ = props.bottomSheet ? "mobile" : "desktop";
    useUIStore.setState({ settingsPage: "appearance", isSettingsDialogOpen: false });
    void useI18nStore.getState().setLocale(state.locale);
    return () => { window.__OPENCHAMBER_SURFACE__ = previousSurface; };
  }, [props.bottomSheet, state.locale]);

  useLayoutEffect(() => {
    if (!frame) return;
    const marked = {
      "dialog-content": id,
      "dialog-overlay": `${id}-backdrop`,
      "dialog-header": `${id}-header`,
      "dialog-title": `${id}-title`,
      "dialog-description": `${id}-description`,
      "dialog-footer": `${id}-footer`,
      "dialog-close": `${id}-close-icon`,
    };
    const tag = () => {
      for (const [slot, testId] of Object.entries(marked)) {
        frame.querySelector(`[data-slot="${slot}"]`)?.setAttribute("data-testid", testId);
      }
      const buttons = frame.querySelectorAll('[data-slot="dialog-footer"] button');
      buttons[0]?.setAttribute("data-testid", `${id}-settings`);
      buttons[1]?.setAttribute("data-testid", `${id}-close`);
    };
    const observer = new MutationObserver(tag);
    observer.observe(frame, { childList: true, subtree: true });
    tag();
    return () => observer.disconnect();
  }, [frame, id]);

  return (
    <div ref={setFrame} dir={direction} style={{ position: "relative", transform: "translateZ(0)", overflow: "hidden", width, height }}>
      {frame && locale === state.locale ? (
        <RuntimeAPIContext.Provider value={apis}>
          <OverlayContainerContext.Provider value={frame}>
            <div data-testid={`${id}-frame`} className="p-4">
              <Button data-testid={`${id}-trigger`} variant="outline" onClick={() => setOpen(true)}>
                {t("gitView.context.configure")}
              </Button>
            </div>
            <RepositoryConfigurationDialog open={open} directory={props.directory} onOpenChange={setOpen} />
          </OverlayContainerContext.Provider>
        </RuntimeAPIContext.Provider>
      ) : null}
    </div>
  );
}

export function RepositoryConfigurationDialogFixture() {
  const params = new URLSearchParams(location.search);
  const state = repositoryConfigurationState(params.get("state") ?? location.hash.slice(1));
  return (
    <I18nProvider>
      <DialogFrame state={state} />
    </I18nProvider>
  );
}
