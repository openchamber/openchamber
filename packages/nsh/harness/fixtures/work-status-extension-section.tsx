import { host, signal, View } from "nsh";
import type { GuestStatusActionEvent } from "@openchamber/sdk";
import { useUIStore } from "@/stores/useUIStore";

import { showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { PauseClock } from "../../src/ui/pause-clock";
import { WorkStatusPresence } from "../../src/ui/work-status-presence";
import { WorkStatusExtensionSection } from "../../src/ui/work-status-extension-section";
import type { ExtensionGuestViewData } from "../../src/ui/work-status-extension-section";
import { workStatusExtensionSectionColumns, workStatusExtensionSectionStates } from "../../src/ui/work-status-extension-section.states";
import type { WorkStatusExtensionSectionState } from "../../src/ui/work-status-extension-section.states";
import { probe } from "../probe";

function SectionCase({ state }: { state: WorkStatusExtensionSectionState }) {
  const { id, width, direction, props } = state;
  const view = signal(state.view);
  const failure = signal(state.failure);
  const directory = signal(props.directory);
  const sessionId = signal(props.sessionId);
  let finish: (() => void) | undefined;
  let choice: GuestStatusActionEvent | undefined;
  const guestView: ExtensionGuestViewData = {
    get view() {
      if (state.throws) throw new Error("Fixture source could not render");
      return view();
    },
    get failure() {
      return failure();
    },
    postAction: (event) => {
      probe(`${id}:post:${JSON.stringify(event)}`)();
      choice = event;
      return event.id === "refresh"
        ? new Promise<{ ok: true }>((resolve) => { finish = () => resolve({ ok: true }); })
        : Promise.resolve({ ok: true });
    },
    refresh: async () => {
      if (state.failAfterAction) failure.set("unreachable");
      const latest = view();
      const selection = choice;
      if (!latest || !selection?.value) return;
      const value = selection.value;
      view.set({
        ...latest,
        controls: latest.controls?.map((control) => control.kind === "select" && control.id === selection.id ? { ...control, value } : control),
      });
    },
  };
  return (
    <View testID={`${id}-frame`} style={{ width: width ?? 360, direction }}>
      <PauseClock paused>
        <WorkStatusPresence.Provider value={(sectionId, present) => probe(`${id}:presence:${sectionId}:${present}`)()}><WorkStatusExtensionSection
          testID={id}
          guest={props.guest}
          directory={directory()}
          sessionId={sessionId()}
          guestIconSrc={state.guestIconSrc}
          touch={state.touch}
          guestView={state.view || state.failure || state.throws ? guestView : undefined}
        /></WorkStatusPresence.Provider>
      </PauseClock>
      {host.params.live === "true" && id === "ext-section-folded" ? (
        <View class="flex-row flex-wrap gap-1">
          <Button testID="finish" label="Finish" onPress={() => finish?.()} />
          <Button testID="locale" label="Arabic" onPress={() => void showLocale("ar")} />
          <Button testID="clear" label="Clear" onPress={() => view.set({ rows: [{ kind: "line", id: "next", label: "New sample" }] })} />
          <Button testID="directory" label="Directory" onPress={() => directory.set("/workspace/other")} />
          <Button testID="session" label="Session" onPress={() => sessionId.set("ses_other")} />
          <Button testID="hide" label="Hide" onPress={() => directory.set(null)} />
        </View>
      ) : null}
    </View>
  );
}

export function WorkStatusExtensionSectionFixture() {
  useUIStore.setState({
    workStatusExpandedSections: Object.fromEntries(workStatusExtensionSectionStates.flatMap((state) =>
      state.storedExpanded === undefined ? [] : [[`ext:${state.props.guest.id}`, state.storedExpanded]],
    )),
  });
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground">
      {workStatusExtensionSectionColumns.map((column) => (
        <View class="items-start gap-3">
          {column.map((state) => <SectionCase state={state} />)}
        </View>
      ))}
    </View>
  );
}
