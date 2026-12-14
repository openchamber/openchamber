import { useEffect, useState } from "react";

import { ShortcutRecordingDialog } from "@/components/sections/openchamber/ShortcutRecordingDialog";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";
import { getShortcutAction } from "@/lib/shortcuts";
import { useUIStore } from "@/stores/useUIStore";

import { shortcutRecordingDialogStates, shortcutRecordingFixtureState } from "../../../src/ui/shortcut-recording-dialog.states";
import { Tagger } from "./tag";

type State = ReturnType<typeof shortcutRecordingFixtureState>;

function TagDialog({ id }: { id: string }) {
  const { t } = useI18n();
  return <Tagger apply={(root) => {
    const tag = (element: Element | null | undefined, part?: string) => {
      element?.setAttribute("data-testid", part ? `${id}-${part}` : id);
    };
    const popup = root.querySelector('[data-slot="dialog-content"]');
    if (!popup) return;
    tag(popup);
    tag(root.querySelector('[data-slot="dialog-overlay"]'), "backdrop");
    for (const part of ["header", "title", "description", "footer"]) {
      tag(popup.querySelector(`[data-slot="dialog-${part}"]`), part);
    }
    const recorder = popup.querySelector('[tabindex="0"].min-h-28');
    tag(recorder, "recorder");
    tag(recorder?.querySelector("span"), "placeholder");
    recorder?.querySelectorAll("kbd:not(.border-dashed)").forEach((chord, index) => tag(chord, `chord-${index + 1}`));
    tag(recorder?.querySelector("kbd.border-dashed"), "preview");
    const footer = popup.querySelector('[data-slot="dialog-footer"]');
    tag(footer?.querySelector("button:first-child"), "cancel");
    tag(footer?.querySelector("button:last-child"), "confirm");
    tag(popup.querySelector(':scope > p[class*="status-error"]'), "error");
    const warnings = Array.from(popup.querySelectorAll(':scope > p[class*="status-warning"]'));
    const contextualPrefix = t("settings.openchamber.keyboardShortcuts.warning.contextualPrefix", { action: "{action}" }).split("{action}")[0];
    for (const warning of warnings) {
      const part = warning.textContent === t("settings.openchamber.keyboardShortcuts.warning.riskyBrowserShortcut")
        ? "risky"
        : contextualPrefix && warning.textContent?.startsWith(contextualPrefix)
          ? "contextual"
          : "replacement";
      tag(warning, part);
    }
  }} />;
}

function RecordingFixture({ state }: { state: State }) {
  const { t } = useI18n();
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(state.initiallyOpen);
  const ready = useI18nStore((value) => value.locale === state.locale);
  const action = getShortcutAction(state.action.id);

  useEffect(() => {
    useUIStore.getState().setOverviewFeatureAvailable(state.overviewFeatureAvailable);
    if (!ready) void useI18nStore.getState().setLocale(state.locale);
  }, [ready, state]);

  return (
    <div
      ref={setFrame}
      dir={state.direction}
      className="bg-background text-foreground"
      style={{ position: "relative", transform: "translateZ(0)", overflow: "hidden", width: state.width, height: 420 }}
    >
      {frame && ready && action?.customizable ? (
        <OverlayContainerContext.Provider value={frame}>
          {!open ? (
            <div style={{ padding: 16 }}>
              <Button data-testid={`${state.id}-open`} onClick={() => setOpen(true)}>
                {t("settings.openchamber.keyboardShortcuts.dialog.title", { action: t(action.settingsLabelKey) })}
              </Button>
            </div>
          ) : null}
          <ShortcutRecordingDialog
            action={open ? action : null}
            overrides={state.overrides}
            maxChords={state.maxChords}
            onSave={() => undefined}
            onOpenChange={setOpen}
          />
          <TagDialog id={state.id} />
        </OverlayContainerContext.Provider>
      ) : null}
    </div>
  );
}

export function ShortcutRecordingDialogFixture() {
  const params = new URLSearchParams(location.search);
  const state = shortcutRecordingFixtureState(location.hash.slice(1) || params.get("state") || params.get("unit") || "");
  return <I18nProvider><RecordingFixture state={state} /></I18nProvider>;
}

export const shortcutRecordingFixtures = shortcutRecordingDialogStates.map(({ id }) => [id, ShortcutRecordingDialogFixture] as const);
