import { host, signal, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { ToolRowBody } from "../../src/ui/tool-row-body";
import { initialToolRowCompletion, toolRowBodyLocale, toolRowBodyProgress, toolRowBodyStates } from "../../src/ui/tool-row-body.states";
import type { ToolRowBodyState } from "../../src/ui/tool-row-body.states";
import { probe } from "../probe";

function RowCase({ state }: { state: ToolRowBodyState }) {
  const { id, width, direction, props } = state;
  const open = signal(true);
  const retried = signal(false);
  const retry = () => {
    probe(`${id}:retry`)();
    retried.set(true);
  };
  const toggle = () => {
    probe(`${id}:toggle`)();
    open.set(false);
  };
  const initial = initialToolRowCompletion(state, retry);

  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      {open() ? <ToolRowBody {...props} bodyTestID={id} completion={retried() ? toolRowBodyProgress : initial} onToggle={toggle} /> : null}
    </View>
  );
}

export function ToolRowBodyFixture() {
  void showLocale(toolRowBodyLocale);
  const states = toolRowBodyStates.filter(({ id }) => !host.params.case || host.params.case === id);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {locale() === toolRowBodyLocale ? states.map((state) => <RowCase state={state} />) : null}
    </View>
  );
}
