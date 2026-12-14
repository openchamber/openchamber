import { host, platform, Text, View } from "nsh";

import { FilePreviewCommentMenu } from "../../src/ui/file-preview-comment-menu";
import { FILE_PREVIEW_CONTENT, FILE_PREVIEW_PATH, filePreviewCommentMenuState } from "../../src/ui/file-preview-comment-menu.states";
import { probe } from "../probe";

export function FilePreviewCommentMenuFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = filePreviewCommentMenuState(String(host.params.state ?? host.params.unit ?? ""));
  return (
    <View testID="fixture" class="self-start bg-background p-4 text-foreground" style={{ width: state.frame.width, height: state.frame.height, direction: state.direction }}>
      <View testID={`${state.id}-content`}>
        <Text class="font-mono text-[12.5px] leading-[18px]">{FILE_PREVIEW_CONTENT}</Text>
      </View>
      <FilePreviewCommentMenu
        testID={state.id}
        filePath={FILE_PREVIEW_PATH}
        fileContent={FILE_PREVIEW_CONTENT}
        selection={state.selected ? { text: state.selected, anchor: { x: 260, y: 42 }, rects: [{ left: 16, top: 52, width: 480, height: 18 }] } : null}
        addDraft={(draft) => {
          probe(`${state.id}:addDraft:${draft.startLine}-${draft.endLine}:${draft.text}`)();
          return "draft-1";
        }}
        clearSelection={probe(`${state.id}:clearSelection`)}
        focusChatInput={probe(`${state.id}:focusChatInput`)}
      />
    </View>
  );
}
