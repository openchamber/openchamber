import { Storage, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { RecoveryKitPanel } from "../../src/ui/recovery-kit-panel";
import { recoveryKitPanelStates } from "../../src/ui/recovery-kit-panel.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

export function RecoveryKitPanelFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {recoveryKitPanelStates.map(({ id, width, direction, copyFails, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <RecoveryKitPanel
            testID={id}
            {...props}
            onConfirm={(check) => probe(`${id}:onConfirm:${check}`)()}
            downloadKit={(text, fileName) => {
              probe(`${id}:download:${fileName}`)();
              void Storage.setItem(`${id}:file`, text);
            }}
            copyText={async (value) => {
              probe(`${id}:copy:${value}`)();
              return copyFails ? { ok: false, error: "Clipboard unavailable" } : { ok: true };
            }}
            onCancel={probe(`${id}:onCancel`)}
          />
        </View>
      ))}
      <Toaster closeLabel={t("dialog.common.actions.close")} testIDs={{ "toast-1": "recovery-kit-panel-copied" }} />
    </View>
  );
}
