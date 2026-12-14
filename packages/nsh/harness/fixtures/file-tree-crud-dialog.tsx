import { host, platform, signal, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { FileTreeCrudDialog } from "../../src/ui/file-tree-crud-dialog";
import { fileTreeCrudDialogState } from "../../src/ui/file-tree-crud-dialog.states";
import { probe } from "../probe";

export { fileTreeCrudDialogFixtureNames } from "../../src/ui/file-tree-crud-dialog.states";

export function FileTreeCrudDialogFixture() {
  const requested = host.params.state ?? host.params.case ?? host.params.unit;
  const state = fileTreeCrudDialogState(String(requested ?? ""));
  const { id, direction, props } = state;
  const active = signal(props.activeDialog);
  const input = signal(props.inputValue);
  const submitting = signal(props.isSubmitting);
  const changed = probe(`${id}:onInputChange`);
  const submitted = probe(`${id}:onSubmit`);
  const closed = probe(`${id}:onClose`);
  const opened = probe(`${id}:open`);

  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  if (locale() !== state.locale) void showLocale(state.locale);

  return (
    <View testID="fixture" class="flex-1 self-stretch bg-background text-foreground antialiased" style={{ direction }}>
      {locale() !== state.locale ? null : (
        <View testID={`${id}-frame`} class="flex-1">
          <View class="items-start p-4" accessibilityElementsHidden={active() !== null}>
            <Button
              testID={`${id}-open`}
              label={t("sidebarFilesTree.dialog.createFile.title")}
              variant="outline"
              onPress={() => {
                opened();
                input.set("");
                submitting.set(false);
                active.set("createFile");
              }}
            />
          </View>
          <FileTreeCrudDialog
            testID={id}
            activeDialog={active()}
            dialogData={props.dialogData}
            inputValue={input()}
            isSubmitting={submitting()}
            onInputChange={(value) => {
              changed();
              probe(`${id}:input:${value}`)();
              input.set(value);
            }}
            onSubmit={() => {
              submitted();
              probe(`${id}:submit:${active()}:${input()}`)();
              if ((active() === "delete" || input().trim()) && !submitting()) submitting.set(true);
            }}
            onClose={() => {
              closed();
              active.set(null);
            }}
          />
        </View>
      )}
    </View>
  );
}
