import { host, signal, View } from "nsh";

import { CommentTextEditor } from "../../src/ui/comment-text-editor";
import type { CommentImagePaste } from "../../src/ui/comment-text-editor";
import { commentTextEditorStates } from "../../src/ui/comment-text-editor.states";
import type { CommentTextEditorState } from "../../src/ui/comment-text-editor.states";
import { probe } from "../probe";

function imagePaste(id: string): CommentImagePaste {
  const pendingFilenames = new Set<string>();
  const pasted = probe(`${id}:paste-image`);
  return {
    pendingFilenames,
    takePastedImages: (paste, _value, selection) => {
      const image = paste.files.find((file) => file.type.startsWith("image/"));
      if (!image) return null;
      pasted();
      pendingFilenames.add(image.name);
      return { from: selection.start, to: selection.end, insertion: `[${image.name}]` };
    },
  };
}

function Editor(props: { state: CommentTextEditorState }) {
  const { id } = props.state;
  const value = signal(props.state.props.value);
  return (
    <CommentTextEditor
      testID={id}
      {...props.state.props}
      value={value()}
      imagePaste={imagePaste(id)}
      onChange={(next) => {
        probe(`${id}:change`)();
        value.set(next);
      }}
      onSubmit={probe(`${id}:submit`)}
      onCancel={probe(`${id}:cancel`)}
      onBlur={probe(`${id}:blur`)}
    />
  );
}

export function CommentTextEditorFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {commentTextEditorStates.map((state) => (
        <View testID={`${state.id}-frame`} class="flex-row" style={{ width: Number(host.params[`${state.id}-width`]) || state.width, direction: state.direction }}>
          <Editor state={state} />
        </View>
      ))}
    </View>
  );
}
