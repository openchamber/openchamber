import "../../src/host/install";

import { computed, effect, keymap, mount, signal, Text, View } from "nsh";

import { SessionProjectScroller } from "../../src/ui/session-project-scroller";
import { scrollerFixtureInput, scrollerState } from "../../src/ui/session-project-scroller.states";

mount(() => {
  const updates = signal(0);
  effect(() => keymap.bind("f6", () => updates.set(1), { when: "always" }));
  const input = computed(() => {
    const first = scrollerFixtureInput(scrollerState("session-project-scroller-projects"), 0, () => undefined);
    if (updates() === 0) return first;
    const rows = first.model.rowModel.rows.map((row) => row.kind === "project-header" && row.key === "project-b"
      ? { ...row, section: { ...row.section, project: { ...row.section.project, label: "Renamed project" } } }
      : { ...row });
    return { ...first, model: { ...first.model, rowModel: { ...first.model.rowModel, rows } } };
  });
  return (
    <View class="h-[600px] w-[320px] flex-col">
      <Text>{`updates:${updates()}`}</Text>
      <View class="flex-1"><SessionProjectScroller testID="list" model={input().model} view={input().view} actions={input().actions} /></View>
    </View>
  );
});
