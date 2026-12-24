import { host, signal, View } from "nsh";
import { t as localeText } from "nsh/i18n";

import { t } from "../../src/lib/i18n";
import { QuickSessionAction } from "../../src/ui/quick-session-action";
import { archiveLabelKey, deleteLabelKey, quickSessionActionFixtureStates } from "../../src/ui/quick-session-action.states";
import { loadEngineLocale } from "../engine-locale";
import { probe } from "../probe";

type State = ReturnType<typeof quickSessionActionFixtureStates>[number];

function ActionFrame({ state }: { state: State }) {
  const result = signal<"archive" | "delete" | null>(null);
  const loaded = signal(!state.locale);
  const releaseShiftOnDown = host.params.releaseShiftOnDown === "true";
  const shiftHeld = signal(releaseShiftOnDown ? true : state.props.shiftHeld);
  if (state.locale) void loadEngineLocale(state.locale).then(() => loaded.set(true));

  const labels = (key: typeof archiveLabelKey | typeof deleteLabelKey) =>
    state.locale ? localeText(key, { locale: state.locale }) : t(key);
  const id = state.id;
  const action = (kind: "archive" | "delete") => {
    probe(`${id}:${kind}`)();
    result.set(kind);
  };

  return (
    <View testID={`${id}-frame`} class="relative items-start" style={{ width: state.width, direction: state.direction }}>
      {loaded() ? (
        <QuickSessionAction
          testID={id}
          {...state.props}
          shiftHeld={shiftHeld()}
          archiveLabel={labels(archiveLabelKey)}
          deleteLabel={labels(deleteLabelKey)}
          onPointerDown={() => {
            probe(`${id}:pointerdown`)();
            if (releaseShiftOnDown) shiftHeld.set(false);
          }}
          onMouseDown={probe(`${id}:mousedown`)}
          onArchive={(event) => {
            if (releaseShiftOnDown && event.modifiers.shift) probe(`${id}:archived-with-stale-shift`)();
            action("archive");
          }}
          onDelete={() => action("delete")}
        />
      ) : null}
      {result() ? <View testID={`${id}-${result()}-called`} class="absolute start-0 top-0 size-px pointer-events-none" /> : null}
    </View>
  );
}

export function QuickSessionActionFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-12 bg-background px-24 py-16">
      {quickSessionActionFixtureStates(String(host.params.state ?? "")).map((state) => <ActionFrame state={state} />)}
    </View>
  );
}
