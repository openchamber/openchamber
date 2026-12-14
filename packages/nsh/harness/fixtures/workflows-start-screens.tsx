import { host, platform, signal, Storage, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { Toaster } from "../../src/ui/sonner";
import { WorkflowsEmptyState, WorkflowsEnableState } from "../../src/ui/workflows-start-screens";
import type { NewWorkflowPreset } from "../../src/ui/workflows-start-screens";
import {
  WORKFLOWS_START_ERROR,
  WORKFLOWS_START_LOCALE,
  workflowsManagedState,
  workflowsStartScreensColumns,
} from "../../src/ui/workflows-start-screens.states";
import type { WorkflowsStartScreenState } from "../../src/ui/workflows-start-screens.states";
import { probe } from "../probe";

function Frame({ state }: { state: WorkflowsStartScreenState }) {
  const { id, width, height, direction, kind } = state;
  const enabled = signal(false);
  const opened = probe(`${id}:onNew`);
  const onNew = (preset: NewWorkflowPreset | null) => {
    opened();
    void Storage.setItem(`${id}:preset`, JSON.stringify(preset));
  };

  return (
    <View testID={`${id}-frame`} style={{ width, height, direction }}>
      {kind === "empty" || enabled() ? (
        <WorkflowsEmptyState testID={kind === "empty" ? id : `${id}-saved`} onNew={onNew} />
      ) : (
        <WorkflowsEnableState
          testID={id}
          allowedByPolicy={kind === "managed" ? false : undefined}
          updateDesktopSettings={async (changes) => {
            probe(`${id}:save`)();
            void Storage.setItem(`${id}:changes`, JSON.stringify(changes));
            if (kind === "pending") return new Promise<{ ok: boolean }>(() => {});
            return { ok: kind === "enable" };
          }}
          setAgentWorkflowToolEnabled={(value) => {
            probe(`${id}:setEnabled`)();
            enabled.set(value);
          }}
        />
      )}
    </View>
  );
}

export function WorkflowsStartScreensFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(WORKFLOWS_START_LOCALE);
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased">
      {locale() === WORKFLOWS_START_LOCALE ? (
        workflowsStartScreensColumns.map((column) => (
          <View class="items-start gap-3">
            {column.map((state) => <Frame state={state} />)}
          </View>
        ))
      ) : null}
      <Toaster closeLabel={t("dialog.common.actions.close")} testIDs={{ "toast-1": WORKFLOWS_START_ERROR }} />
    </View>
  );
}

export function WorkflowsStartScreensManagedFixture() {
  void showLocale(WORKFLOWS_START_LOCALE);
  return (
    <View testID="fixture" class="self-start items-start bg-background p-4 text-foreground antialiased">
      {locale() === WORKFLOWS_START_LOCALE ? <Frame state={workflowsManagedState} /> : null}
    </View>
  );
}
