import { useEffect, useLayoutEffect, useState } from "react";

import { TerminalTabRenameDialog } from "@/components/terminal/TerminalTabRenameDialog";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";

import { terminalRenameOpeningLabel, terminalRenameState } from "../../../src/ui/terminal-tab-rename-dialog.states";
import type { TerminalTabRenameDialogState } from "../../../src/ui/terminal-tab-rename-dialog.states";
import { Tagger } from "./tag";

function Frame({ state }: { state: TerminalTabRenameDialogState }) {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [label, setLabel] = useState(state.props.currentLabel);
  const { t } = useI18n();
  const tag = (root: HTMLElement) => {
    const parts = {
      "": '[data-slot="dialog-content"]',
      "-backdrop": '[data-slot="dialog-overlay"]',
      "-header": '[data-slot="dialog-header"]',
      "-title": '[data-slot="dialog-title"]',
      "-field": '[data-slot="input"]',
      "-footer": '[data-slot="dialog-footer"]',
      "-cancel": '[data-slot="dialog-footer"] button:first-of-type',
      "-save": '[data-slot="dialog-footer"] button:last-of-type',
      "-close": '[data-slot="dialog-close"]',
    };
    for (const [part, selector] of Object.entries(parts)) root.querySelector(selector)?.setAttribute("data-testid", `${state.id}${part}`);
  };
  return (
    <div ref={setFrame} dir={state.direction} className="h-dvh w-screen bg-background p-4 text-foreground">
      <Button
        data-testid={`${state.id}-trigger`}
        size="sm"
        variant="ghost"
        onClick={() => setLabel(terminalRenameOpeningLabel(state))}
      >
        {t("terminalView.tabs.renameDialog.title")}
      </Button>
      {frame ? (
        <OverlayContainerContext.Provider value={frame}>
          <TerminalTabRenameDialog currentLabel={label} onRename={() => undefined} onClose={() => setLabel(null)} />
          <Tagger apply={tag} />
        </OverlayContainerContext.Provider>
      ) : null}
    </div>
  );
}

export function TerminalTabRenameDialogFixture() {
  const params = new URLSearchParams(location.search);
  const state = terminalRenameState(params.get("state") ?? (location.hash.slice(1) || params.get("unit")));
  const locale = useI18nStore((store) => store.locale);
  const [surfaceReady, setSurfaceReady] = useState(false);
  useEffect(() => {
    if (locale !== state.locale) void useI18nStore.getState().setLocale(state.locale);
  }, [locale, state.locale]);
  useLayoutEffect(() => {
    const previous = window.__OPENCHAMBER_SURFACE__;
    window.__OPENCHAMBER_SURFACE__ = state.props.bottomSheet ? "mobile" : "desktop";
    setSurfaceReady(true);
    return () => {
      window.__OPENCHAMBER_SURFACE__ = previous;
    };
  }, [state]);
  return surfaceReady && locale === state.locale ? <I18nProvider><Frame state={state} /></I18nProvider> : null;
}
