import { host, platform, signal, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { FOCUS_FILL } from "../../src/ui/focus";
import { SaveProjectPlanDialog } from "../../src/ui/save-project-plan-dialog";
import { saveProjectPlanDialogState } from "../../src/ui/save-project-plan-dialog.states";
import { probe } from "../probe";

export function SaveProjectPlanDialogFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  const state = saveProjectPlanDialogState(String(host.params.state ?? ""));
  const { id, direction, props } = state;
  const ready = signal(state.locale === "en");
  if (state.locale !== "en") void showLocale(state.locale).then((loaded) => ready.set(loaded));
  const open = signal(props.open);
  const saving = signal(props.saving ?? false);
  return (
    <View testID="fixture" class="flex-1 self-stretch bg-background text-foreground" style={{ direction }}>
      <If when={ready()}>
        <View class="items-start p-4" accessibilityElementsHidden={open()}>
          <Button
            testID={`${id}-trigger`}
            variant="outline"
            class={FOCUS_FILL}
            label={t("saveProjectPlanDialog.title")}
            onPress={() => open.set(true)}
          />
        </View>
        <SaveProjectPlanDialog
          testID={id}
          open={open()}
          saving={saving()}
          initialTitle={props.initialTitle}
          sourceText={props.sourceText}
          onOpenChange={(next) => {
            probe(`open:${next}`)();
            open.set(next);
          }}
          onSave={(title) => {
            probe("save")();
            probe(`title:${title}`)();
            saving.set(true);
          }}
        />
      </If>
    </View>
  );
}
