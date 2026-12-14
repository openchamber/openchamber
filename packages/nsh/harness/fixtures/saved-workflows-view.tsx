import { host, platform, signal, View } from "nsh";

import { direction, locale, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { SavedWorkflowTriggers, type SavedWorkflowTriggersProps } from "../../src/ui/saved-workflows-view";
import { SAVED_WORKFLOWS_DIRECTORY, SAVED_WORKFLOWS_ERROR, savedWorkflowsViewColumns, type SavedWorkflowsViewState } from "../../src/ui/saved-workflows-view.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

type WriteInput = Parameters<NonNullable<SavedWorkflowTriggersProps["setSavedWorkflowTriggers"]>>[0];

function WorkflowFrame({ state }: { state: SavedWorkflowsViewState }) {
  const { id, width, direction } = state;
  const workflow = signal(state.workflow);
  let nextEnabled: boolean | undefined;
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <SavedWorkflowTriggers
        testID={id}
        directory={SAVED_WORKFLOWS_DIRECTORY}
        workflow={workflow()}
        setSavedWorkflowTriggers={async (input: WriteInput) => {
          const { directory, name, enabled, fingerprint } = input;
          probe(`${id}:set:${JSON.stringify({ directory, name, enabled, fingerprint })}`)();
          if (state.write === "hold") await new Promise<void>(() => {});
          if (state.write === "fail") throw new Error(SAVED_WORKFLOWS_ERROR);
          nextEnabled = enabled;
        }}
        loadSavedWorkflows={async (directory) => {
          probe(`${id}:load:${directory}`)();
          workflow.set({ ...workflow(), approval: nextEnabled ? "on" : "off" });
        }}
      />
    </View>
  );
}

export function SavedWorkflowsViewFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      <View class="flex-row items-start gap-3">
        {savedWorkflowsViewColumns.map((column) => (
          <View class="items-start gap-3">
            {column.map((state) => <WorkflowFrame state={state} />)}
          </View>
        ))}
      </View>
      <View testID={locale() === "ar" ? "saved-workflows-view-arabic" : undefined}>
        <Button testID="saved-workflows-view-show-arabic" size="sm" variant="outline" label={t("common.language.arabic")} onPress={() => void showLocale("ar")} />
      </View>
      <Toaster rtl={direction() === "rtl"} closeLabel={t("dialog.common.actions.close")} testIDs={{ "toast-1": "saved-workflows-view-failed-toast" }} />
    </View>
  );
}
