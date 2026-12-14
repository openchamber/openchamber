import { View } from "nsh";
import type { FileCanvasHandle } from "@/components/views/files/fileCanvas";

import { GuestFileEditor } from "../../src/ui/guest-file-editor";
import { guestFileEditorBytes, guestFileEditorStates } from "../../src/ui/guest-file-editor.states";
import { probe } from "../probe";

const readOnce = (id: string) => {
  let read = false;
  return (handle: FileCanvasHandle) => {
    if (read) return;
    read = true;
    void Promise.resolve(handle.getContent("save")).then((result) => {
      probe(`${id}:read:${result.ok ? "ok" : result.message}`)();
      handle.markSaved("v1");
    });
  };
};

export function GuestFileEditorFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {guestFileEditorStates.map(({ id, width, height, direction, bytes, props }) => (
        <View testID={`${id}-frame`} style={{ width, height, direction }}>
          <GuestFileEditor
            testID={id}
            {...props}
            loadBytes={() => guestFileEditorBytes(bytes)}
            ref={readOnce(id)}
            onDirtyChange={(dirty) => probe(`${id}:onDirtyChange:${dirty}`)()}
            onEdit={probe(`${id}:onEdit`)}
            onSaveRequest={probe(`${id}:onSaveRequest`)}
            onUnsupported={probe(`${id}:onUnsupported`)}
            onTooLarge={probe(`${id}:onTooLarge`)}
            onLoadFailed={probe(`${id}:onLoadFailed`)}
          />
        </View>
      ))}
    </View>
  );
}
