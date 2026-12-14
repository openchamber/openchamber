import { cleanup, host, platform, Text, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { t } from "../../src/lib/i18n";
import { EditorTreeColumn } from "../../src/ui/editor-tree-column";
import { COLUMN_WIDTH, editorTreeColumnStates, FILE_NAME, FRAME_HEIGHT, RTL_FILE_NAME } from "../../src/ui/editor-tree-column.states";
import { probe } from "../probe";

export function EditorTreeColumnFixture() {
  useUIStore.getState().setContextEditorTreeWidth(COLUMN_WIDTH);
  cleanup(useUIStore.subscribe((state) => probe(`width:${state.contextEditorTreeWidth}`)()));
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background px-16 py-4 text-foreground">
      {editorTreeColumnStates.map(({ id, width, direction, props, child }) => (
        <View testID={`${id}-frame`} class="flex-row bg-muted/30" style={{ width, height: FRAME_HEIGHT, direction }}>
          <EditorTreeColumn testID={id} {...props} layoutDirection={direction}>
            {child === "file" ? (
              <View
                testID={`${id}-file`}
                class="h-7 flex-row items-center px-2"
                role="button"
                accessibilityLabel={FILE_NAME}
                onPress={probe(`${id}:file`)}
              >
                <Text class="text-[13px] leading-5">{FILE_NAME}</Text>
              </View>
            ) : child && (
              <Text testID={`${id}-label`} class="px-2 text-[13px] leading-5">
                {child === "long" ? t("filesView.editor.binaryFileDescription") : child === "loading" ? t("filesView.state.loading") : RTL_FILE_NAME}
              </Text>
            )}
          </EditorTreeColumn>
        </View>
      ))}
    </View>
  );
}
