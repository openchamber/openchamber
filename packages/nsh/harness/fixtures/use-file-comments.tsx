import { effect, Text, untracked, View } from "nsh";

import { useFileDraftReset } from "../../src/ported/components/views/files/view/useFileDraftReset";
import { useHook } from "../../src/state/hooks/use-hook";
import { useFileComments } from "../../src/ui/use-file-comments";
import { fileNodeOf } from "../../src/ui/use-file-assets.states";
import { useFileCommentsStates } from "../../src/ui/use-file-comments.states";
import type { UseFileCommentsState } from "../../src/ui/use-file-comments.states";
import { probe } from "../probe";

const BUTTON = "h-6 self-start justify-center rounded bg-muted px-2 text-[12.5px] leading-[18px] text-foreground";

const outsidePress = new Set<() => void>();
const subscribeOutsidePress = (handler: () => void) => {
  outsidePress.add(handler);
  return () => {
    outsidePress.delete(handler);
  };
};
const pressed = (action: () => void) => () => {
  action();
  for (const handler of [...outsidePress]) handler();
};

function FileCommentsProbe(props: { id: string; state: UseFileCommentsState["props"] }) {
  const draft = { setDraftContent: probe(`${props.id}:setDraftContent`), setIsSaving: probe(`${props.id}:setIsSaving`) };
  const pendingPathMoveRef = { current: null };
  const tabs = { selectedFile: fileNodeOf(props.state.path) };
  useHook(() => {
    useFileDraftReset({ draft, fileDocument: { pendingPathMoveRef }, tabs });
    return null;
  });
  const comments = useFileComments({
    draft,
    editor: { editorViewRef: { current: null } },
    fileDocument: {
      fileContent: props.state.content,
      fileLoading: props.state.loading,
      loadedFilePath: props.state.path,
      pendingPathMoveRef,
    },
    tabs,
    isMobile: false,
    visible: true,
    subscribeOutsidePress,
  });
  effect(() => {
    untracked(() => {
      if (props.state.selection) comments.setLineSelection(props.state.selection);
      if (props.state.text) comments.setCommentText(props.state.text);
    });
  });
  const selection = () => {
    const range = comments.lineSelection;
    return range ? `${range.start}-${range.end}` : "none";
  };
  return (
    <View testID={props.id} class="gap-2 text-[12.5px] leading-[18px]">
      <Text testID={`${props.id}-path`} class="break-words text-muted-foreground">{props.state.path ?? "no file"}</Text>
      <Text testID={`${props.id}-selection`} class="text-foreground">{selection()}</Text>
      <Text testID={`${props.id}-text`} class="break-words text-foreground">{comments.commentText || "no text"}</Text>
      <Text testID={`${props.id}-drafts`} class="text-muted-foreground">{`${comments.filesLineDrafts.length} drafts`}</Text>
      <View testID={`${props.id}-select`} role="button" class={BUTTON} onPress={pressed(() => comments.setLineSelection({ start: 5, end: 3 }))}>
        <Text>Select lines</Text>
      </View>
      <View testID={`${props.id}-type`} role="button" class={BUTTON} onPress={pressed(() => comments.setCommentText("Looks wrong"))}>
        <Text>Type comment</Text>
      </View>
      <View
        testID={`${props.id}-save`}
        role="button"
        class={BUTTON}
        onPress={pressed(() => {
          if (!comments.handleSaveComment("Looks wrong")) probe(`${props.id}:notSaved`)();
        })}
      >
        <Text>Save comment</Text>
      </View>
      <View testID={`${props.id}-cancel`} role="button" class={BUTTON} onPress={pressed(() => comments.cancel())}>
        <Text>Cancel comment</Text>
      </View>
      {comments.wholeFileCommentPanel}
    </View>
  );
}

export function UseFileCommentsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {useFileCommentsStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <FileCommentsProbe id={id} state={props} />
        </View>
      ))}
    </View>
  );
}
