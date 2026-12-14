import { host, signal, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { AddPluginDialog } from "../../src/ui/add-plugin-dialog";
import { ADD_PLUGIN_DIALOG, addPluginDialogFrame, addPluginResult } from "../../src/ui/add-plugin-dialog.states";
import type { AddPluginDialogProps } from "../../src/ui/add-plugin-dialog";
import { Button } from "../../src/ui/button";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

export function AddPluginDialogFixture() {
  const state = addPluginDialogFrame(String(host.params.state ?? host.params.unit));
  const open = signal(state.open);
  const ready = signal(state.locale === "en");
  if (state.locale !== "en") void showLocale(state.locale).then(ready.set);

  const createEntry: NonNullable<AddPluginDialogProps["createEntry"]> = (input) => {
    probe("createEntry")();
    probe(`entry:${JSON.stringify(input)}`)();
    return addPluginResult(state.outcome);
  };
  const createFile: NonNullable<AddPluginDialogProps["createFile"]> = (input) => {
    probe("createFile")();
    probe(`file:${JSON.stringify(input)}`)();
    return addPluginResult(state.outcome);
  };

  return (
    <View testID="fixture" class="self-start bg-background text-foreground antialiased" style={{ width: state.width, height: state.height, direction: state.direction }}>
      {ready() ? (
        <View testID={`${state.id}-frame`} class="h-full w-full items-start p-4">
          {!open() ? (
            <Button
              testID={`${ADD_PLUGIN_DIALOG}-trigger`}
              label={t("settings.plugins.dialog.add.title")}
              onPress={() => {
                probe("open")();
                open.set(true);
              }}
            />
          ) : null}
          <AddPluginDialog
            testID={ADD_PLUGIN_DIALOG}
            open={open()}
            onOpenChange={(next) => {
              probe(`onOpenChange:${next}`)();
              open.set(next);
            }}
            defaultScope={state.defaultScope}
            hasProjectScope={state.directory !== null}
            createEntry={createEntry}
            createFile={createFile}
          />
          <Toaster rtl={state.direction === "rtl"} closeLabel={t("dialog.common.actions.close")} />
        </View>
      ) : null}
    </View>
  );
}
