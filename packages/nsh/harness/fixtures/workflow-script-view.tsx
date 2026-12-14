import { host, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { WorkflowScriptView } from "../../src/ui/workflow-script-view";
import { fixtureHighlightedLines, workflowScriptViewStates } from "../../src/ui/workflow-script-view.states";

export function WorkflowScriptViewFixture() {
  const translated = host.params.locale === "ar";
  const ready = signal(!translated);
  if (translated) void showLocale("ar").then(() => ready.set(true));
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {ready() ? workflowScriptViewStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <WorkflowScriptView testID={id} {...props} highlightedLines={fixtureHighlightedLines} />
        </View>
      )) : null}
    </View>
  );
}
