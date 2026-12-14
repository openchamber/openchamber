import { host, signal, View } from "nsh";
import { useUIStore } from "@/stores/useUIStore";

import { label, showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { Input } from "../../src/ui/input/input";
import { WorkStatusPanel } from "../../src/ui/work-status-panel";
import { hiddenEverything, hiddenExceptSession, hiddenExceptTelemetry, panelFixtures } from "../../src/ui/work-status-panel.states";
import { workStatusExtensionSectionColumns } from "../../src/ui/work-status-extension-section.states";
import { probe } from "../probe";

// The floating card as the app shows it (it watches presses outside itself), with an
// extension section whose Mode control opens a menu: a popup the card opened.
function PopupCase() {
  const state = workStatusExtensionSectionColumns.flat().find((entry) => entry.id === "ext-section-below");
  if (!state?.view) throw new Error("Missing the ext-section-below state");
  const { guest } = state.props;
  const section = `ext:${guest.id}` as const;
  const open = signal(true);
  const view = state.view;
  return (
    <View testID="fixture" class="items-start gap-3 bg-background p-4 text-foreground">
      <Button testID="work-panel-popup-outside" label="Outside" onPress={probe("popup:outside-pressed")} />
      <View testID="work-panel-popup-field" class="w-[200px]">
        <Input label="Field" onBlur={probe("popup:field-blur")} />
      </View>
      {/* A pressable surface under the card and below it, where the Mode menu opens past
          the card's short frame: a press on the menu's former area lands on it. */}
      <View class="relative" style={{ width: 360, height: 320 }}>
        <View testID="work-panel-popup-surface" role="button" accessibilityLabel="Surface" class="absolute inset-0" onPress={probe("popup:surface-pressed")} />
        <View style={{ width: 360, height: 120 }}>
        <WorkStatusPanel
          testID="work-panel-popup" overlay visible={open()}
          sessionId={state.props.sessionId} directory={state.props.directory} repositoryEnabled={false}
          sectionLayout={{
            sectionOrder: [section],
            hiddenSections: [],
            extensionSections: { ids: [section], byId: new Map([[section, guest]]) },
            allSectionsHidden: false,
          }}
          sections={{
            extension: () => ({
              guestView: {
                view,
                failure: undefined,
                refresh: async () => {},
                postAction: (event) => {
                  probe(`popup:post:${JSON.stringify(event)}`)();
                  return Promise.resolve({ ok: true });
                },
              },
            }),
          }}
          onOverlayDismiss={() => { probe("popup:dismiss")(); open.set(false); }}
        />
        </View>
      </View>
    </View>
  );
}

export function WorkStatusPanelFixture() {
  if (host.params.popup === "true") return <PopupCase />;
  const mode = signal<"telemetry" | "empty" | "hidden">("telemetry");
  const overlayOpen = signal(true);
  const setHidden = (next: "telemetry" | "empty" | "hidden") => {
    mode.set(next);
    useUIStore.setState({
      workStatusHiddenSections: next === "hidden" ? hiddenEverything : next === "empty" ? hiddenExceptSession : hiddenExceptTelemetry,
    });
  };
  setHidden("telemetry");
  let outside: (() => void) | undefined;
  return (
    <View testID="fixture" class="items-start gap-3 bg-background p-4 text-foreground">
      <View class="flex-row flex-wrap gap-2">
        <Button testID="work-panel-hide" label="Hide all" onPress={() => { outside?.(); setHidden("hidden"); }} />
        <Button testID="work-panel-no-data" label="No session" onPress={() => { outside?.(); setHidden("empty"); }} />
        <Button testID="work-panel-outside" label="Outside" onPress={() => outside?.()} />
        <Button testID="work-panel-hebrew" label={label("he")} onPress={() => { outside?.(); void showLocale("he"); }} />
      </View>
      {panelFixtures.map(({ id, width, direction, overlay, visible, ...props }) => (
        <View testID={`${id}-frame`} style={{ width, height: 240, direction }}>
          <WorkStatusPanel
            {...props} testID={id} overlay={overlay} visible={visible && (!overlay || overlayOpen())}
            sessionId={mode() === "telemetry" ? "work-panel-session" : null} directory={null} repositoryEnabled={false}
            sectionLayout={{
              sectionOrder: mode() === "telemetry" ? ["telemetry"] : mode() === "empty" ? ["session"] : [],
              hiddenSections: useUIStore((state) => state.workStatusHiddenSections),
              extensionSections: { ids: [], byId: new Map() },
              allSectionsHidden: mode() === "hidden",
            }}
            renderedSections={mode() === "telemetry" ? 1 : 0}
            onColumnChange={props.reserved ? (reserved, besidePanel) => probe(`column:${reserved}:${besidePanel}`)() : undefined}
            onTodoDemand={() => { probe(`todos:${id}`)(); }}
            observeOutsidePress={overlay ? (dismiss) => {
              outside = dismiss;
              return () => { outside = undefined; };
            } : undefined}
            onOverlayDismiss={() => { probe("overlay:dismiss")(); overlayOpen.set(false); }}
          />
        </View>
      ))}
    </View>
  );
}
