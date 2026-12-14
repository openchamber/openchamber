import { signal, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { ReferenceMarkdownEditor } from "../../src/ui/reference-markdown-editor";
import { referenceMarkdownEditorStates } from "../../src/ui/reference-markdown-editor.states";
import type { ReferenceMarkdownEditorState } from "../../src/ui/reference-markdown-editor.states";
import { probe } from "../probe";

function EditorFrame(props: { state: ReferenceMarkdownEditorState }) {
  const { id, width, direction, placeholderKey, labelKey } = props.state;
  const value = signal(props.state.props.value);
  const changed = probe(`${id}:onChange`);
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <ReferenceMarkdownEditor
        testID={id}
        {...props.state.props}
        value={value()}
        placeholder={t(placeholderKey)}
        accessibilityLabel={labelKey ? t(labelKey) : undefined}
        onChange={(next) => {
          value.set(next);
          changed();
        }}
        onSubmit={probe(`${id}:onSubmit`)}
        onCancel={probe(`${id}:onCancel`)}
      />
    </View>
  );
}

export function ReferenceMarkdownEditorFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {referenceMarkdownEditorStates.map((state) => (
        <EditorFrame state={state} />
      ))}
    </View>
  );
}
