import { host, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { Toaster } from "../../src/ui/sonner";
import { toasterOf } from "../../src/ui/toast";
import { CopyValueButton, WorkflowResultView } from "../../src/ui/workflow-result-view";
import {
  copyFailureID,
  copyFailureKey,
  copyLabelKey,
  copySuccessID,
  copyValueStates,
  workflowResultColumns,
} from "../../src/ui/workflow-result-view.states";
import { probe } from "../probe";

export function CopyValueButtonFixture() {
  const toastIDs = () => Object.fromEntries(Object.values(toasterOf().contents()).map((item) => [
    item.id,
    item.kind === "success" ? copySuccessID : copyFailureID,
  ]));
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 pt-16 text-foreground antialiased">
      <View class="flex-row gap-4 ps-12">
        {copyValueStates.map((state) => (
          <View testID={`${state.id}-frame`} style={{ direction: state.direction, width: 120 }}>
            <CopyValueButton
              testID={state.id}
              value={state.value}
              label={"label" in state ? state.label : t(copyLabelKey)}
              copyTextToClipboard={host.params.nativeClipboard === "true" ? undefined : async (value) => {
                probe(`copy:${state.id}:${value}`)();
                return state.failed ? { ok: false, error: t(copyFailureKey) } : { ok: true };
              }}
            />
          </View>
        ))}
      </View>
      <View class="flex-row items-start gap-3">
        {workflowResultColumns.map((column) => (
          <View class="items-start gap-2">
            {column.map(({ id, width, direction, props }) => (
              <View testID={id} style={{ width, direction }}>
                <WorkflowResultView testID={id} {...props} />
              </View>
            ))}
          </View>
        ))}
      </View>
      <Toaster closeLabel={t("dialog.common.actions.close")} testIDs={toastIDs()} />
    </View>
  );
}
