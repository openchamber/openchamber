import { host, platform, signal, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { Dialogs } from "../../src/ui/file-operation-dialogs";
import { FILE_OPERATION_FRAME_HEIGHT, fileOperationDialogFrames, fileOperationDialogsStates } from "../../src/ui/file-operation-dialogs.states";
import { probe } from "../probe";

type Frame = ReturnType<typeof fileOperationDialogFrames>["frames"][number];

function DialogFrame({ frame, interactive }: { frame: Frame; interactive: boolean }) {
  const { id, width, left, top, direction, props } = frame;
  const originalDialog = props.activeDialog ?? "createFile";
  const activeDialog = signal(props.activeDialog);
  const input = signal(props.dialogInputValue);
  const change = probe(`${id}:onDialogInputChange`);
  const submit = probe(`${id}:onDialogSubmit`);
  const close = probe(`${id}:onClose`);
  const region = { position: "absolute" as const, left, top, width, height: FILE_OPERATION_FRAME_HEIGHT, direction };
  const backdropClass = `absolute left-[${left}px] top-[${top}px] w-[${width}px] h-[${FILE_OPERATION_FRAME_HEIGHT}px]`;

  return (
    <View testID={`${id}-frame`} style={region}>
      {interactive ? (
        <View class="items-start p-2" accessibilityElementsHidden={activeDialog() !== null}>
          <Button
            testID={`${id}-trigger`}
            label={t(`filesView.dialog.${originalDialog}.title`)}
            onPress={() => {
              input.set(props.dialogInputValue);
              activeDialog.set(originalDialog);
            }}
          />
          {activeDialog() === null ? <View testID={`${id}-closed`} class="size-px" /> : null}
        </View>
      ) : null}
      <Dialogs
        {...props}
        testID={id}
        activeDialog={activeDialog()}
        dialogInputValue={input()}
        layerStyle={region}
        backdropClass={backdropClass}
        onDialogInputChange={(value) => {
          change();
          probe(`${id}:value:${value}`)();
          input.set(value);
        }}
        onDialogSubmit={async () => {
          submit();
          if (!props.isDialogSubmitting && (activeDialog() === "delete" || input().trim())) activeDialog.set(null);
        }}
        onClose={() => {
          close();
          activeDialog.set(null);
        }}
      />
    </View>
  );
}

export function DialogsFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const selected = fileOperationDialogsStates.find(({ id }) => id === host.params.case)?.id;
  const { frames, locale, width, height } = fileOperationDialogFrames(selected);
  const ready = signal(false);
  void showLocale(locale).then(ready.set);
  return (
    <View testID="fixture" class="relative self-start bg-background text-foreground antialiased" style={{ width, height }}>
      {ready() ? frames.map((frame) => <DialogFrame frame={frame} interactive={selected !== undefined} />) : null}
    </View>
  );
}
