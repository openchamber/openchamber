import { host, platform, signal, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { DirtyBranchSwitchDialog } from "../../src/ui/dirty-branch-switch-dialog";
import { dirtyBranchSwitchDialogState, dirtyBranchSwitchFixtureResult } from "../../src/ui/dirty-branch-switch-dialog.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

export function DirtyBranchSwitchDialogFixture() {
  const state = dirtyBranchSwitchDialogState(String(host.params.state ?? ""));
  const open = signal(state.props.open);
  const ready = signal(state.locale === "en");
  if (!ready()) void showLocale(state.locale).then((loaded) => ready.set(loaded));
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();

  const setOpen = (next: boolean) => {
    probe(`${state.id}:open:${next}`)();
    open.set(next);
  };

  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={{ width: state.width, height: state.height, direction: state.direction }}>
      {ready() ? (
        <>
          <View accessibilityElementsHidden={open()} class="items-start p-4">
            <Button
              testID={`${state.id}-open`}
              size="sm"
              variant="outline"
              label={t("gitView.dirtySwitch.title")}
              onPress={() => setOpen(true)}
            />
          </View>
          <DirtyBranchSwitchDialog
            testID={state.id}
            {...state.props}
            open={open()}
            onOpenChange={setOpen}
            onGenerateMessage={() => {
              probe(`${state.id}:generate`)();
              return dirtyBranchSwitchFixtureResult(state.outcome);
            }}
            onCommitAndSwitch={async (message, pushAfter) => {
              probe(`${state.id}:commit:${message}:${pushAfter}`)();
              await dirtyBranchSwitchFixtureResult(state.outcome);
              open.set(false);
            }}
            onRevertAndSwitch={async () => {
              probe(`${state.id}:revert`)();
              await dirtyBranchSwitchFixtureResult(state.outcome);
              open.set(false);
            }}
          />
          <Toaster rtl={state.direction === "rtl"} closeLabel={t("dialog.common.actions.close")} />
        </>
      ) : null}
    </View>
  );
}
