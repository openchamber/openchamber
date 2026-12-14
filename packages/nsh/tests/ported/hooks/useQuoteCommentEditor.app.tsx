import { mount, signal, Text, View } from "nsh";
import type { InputRef } from "nsh";
import { Input } from "nsh/base";

import { probe } from "../../../harness/probe";
import { useQuoteCommentEditor } from "../../../src/ported/hooks/useQuoteCommentEditor";
import { useHook } from "../../../src/state/hooks/use-hook";
import { Button } from "../../../src/ui/button";

type EditorRef = { current: InputRef | null };

function Fixture() {
  const editing = signal(false);
  const comment = signal("Original note");
  const dictating = signal(false);
  const input: EditorRef = { current: null };
  const editor = useHook(() => useQuoteCommentEditor(comment(), editing(), input, {
    fieldKey: "fixture:quote",
    dictating: dictating(),
    discardFieldDictations: (key) => { probe(`discard:${key}`)(); },
  }));
  return (
    <View class="w-80 gap-1 p-4">
      <Button testID="open" label="Edit" onPress={() => editing.set(true)} />
      <Button testID="close" label="Close" onPress={() => editing.set(false)} />
      <Button testID="replace" label="Update original" onPress={() => comment.set("New source")} />
      <Button testID="record" label="Record" onPress={() => dictating.set(true)} />
      <Button testID="wrap" label="Report wrapped" onPress={() => editor().onContentSizeChange({ size: { width: 80, height: 164 } })} />
      <Button testID="unwrap" label="Report one line" onPress={() => editor().onContentSizeChange({ size: { width: 80, height: 20 } })} />
      <Button testID="clear" label="Clear" onPress={() => editor().setDraft("")} />
      {editing() ? (
        <Input ref={(node) => { input.current = node; }} testID="draft" multiline value={editor().draft}
          onChange={({ value }) => editor().setDraft(value)} class="h-8" />
      ) : null}
      <Text testID="metrics">{`${editor().height}:${editor().stacked}:${editor().dictating}`}</Text>
    </View>
  );
}

mount(Fixture);
