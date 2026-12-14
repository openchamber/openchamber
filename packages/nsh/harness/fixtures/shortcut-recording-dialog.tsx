import { host, platform, signal, View } from "nsh";
import type { ShortcutBindingConflict } from "@/lib/shortcuts";
import { useUIStore } from "@/stores/useUIStore";

import { showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { ShortcutRecordingDialog } from "../../src/ui/shortcut-recording-dialog";
import { abortRun, addSelection, overview, shortcutRecordingDialogStates, shortcutRecordingFixtureState } from "../../src/ui/shortcut-recording-dialog.states";
import { probe } from "../probe";

function fixtureConflicts(
  combo: string,
  overrides: Record<string, string>,
  overviewAvailable: boolean,
): ShortcutBindingConflict[] {
  if (combo === "escape") return [{ action: abortRun, kind: "exact" }];
  if (combo.startsWith("escape ")) return [{ action: abortRun, kind: "prefix" }];
  if (combo === "mod+l" || (combo === "x" && overrides[addSelection.id] === "x")) {
    return [{ action: addSelection, kind: "exact" }];
  }
  if (combo === "x" && overrides[addSelection.id] === "x y") return [{ action: addSelection, kind: "prefix" }];
  if (combo === "x" && overrides[overview.id] === "x y") {
    return [{ action: overview, kind: overviewAvailable ? "prefix" : "hidden-prefix" }];
  }
  return [];
}

export function ShortcutRecordingDialogFixture() {
  const state = shortcutRecordingFixtureState(String(host.params.state ?? host.params.unit));
  const { id, action } = state;
  const open = signal(state.initiallyOpen);
  const ready = signal(state.locale === "en");
  if (!ready()) void showLocale(state.locale).then((loaded) => ready.set(loaded));
  useUIStore.getState().setOverviewFeatureAvailable(state.overviewFeatureAvailable);
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();

  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={{ width: state.width, height: 420, direction: state.direction }}>
      {ready() ? (
        <>
          {!open() ? (
            <View class="items-start p-4">
              <Button
                testID={`${id}-open`}
                label={t("settings.openchamber.keyboardShortcuts.dialog.title", { action: t(action.settingsLabelKey) })}
                onPress={() => open.set(true)}
              />
            </View>
          ) : null}
          <ShortcutRecordingDialog
            testID={id}
            action={open() ? action : null}
            overrides={state.overrides}
            maxChords={state.maxChords}
            getShortcutBindingConflicts={(_actionId, combo, overrides, available) => fixtureConflicts(combo, overrides, available)}
            isRiskyBrowserShortcut={(combo) => combo.split(" ").includes("mod+s")}
            onSave={(actionId, combo, replacement) => {
              probe(`${id}:onSave`)();
              probe(`${id}:saved:${actionId}:${combo}:${replacement ?? ""}`)();
            }}
            onOpenChange={(next) => {
              probe(`${id}:onOpenChange`)();
              open.set(next);
            }}
          />
        </>
      ) : null}
    </View>
  );
}

export const shortcutRecordingFixtures = shortcutRecordingDialogStates.map(({ id }) => [id, ShortcutRecordingDialogFixture] as const);
