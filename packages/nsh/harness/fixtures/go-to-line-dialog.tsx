import { signal, View } from "nsh";
import type { EditorRef } from "nsh/base";

import { CodeMirrorEditor } from "../../src/ui/code-mirror-editor/code-mirror-editor";
import { GoToLineDialog } from "../../src/ui/go-to-line-dialog";
import { goToLineDialogStates, goToLineDocument } from "../../src/ui/go-to-line-dialog.states";
import type { GoToLineDialogState } from "../../src/ui/go-to-line-dialog.states";
import { probe } from "../probe";

function State(props: { state: GoToLineDialogState }) {
  const { id, width, direction, editor, props: values } = props.state;
  const open = signal(values.open);
  const focusMoves = signal(0);
  const isOpen = () => {
    focusMoves();
    return open();
  };
  const view = signal<EditorRef | null>(null);
  const viewRef = {
    get current() {
      return view();
    },
  };
  const dialog = (
    <GoToLineDialog
      testID={id}
      open={isOpen()}
      variant={values.variant}
      viewRef={viewRef}
      onOpenChange={(next) => {
        probe(`open-change:${id}:${String(next)}`)();
        open.set(next);
      }}
    />
  );
  return (
    <View testID={`${id}-frame`} style={{ width, direction }} onFocusIn={() => {
      probe(`focus:${id}`)();
      focusMoves.update((count) => count + 1);
    }}>
      <View testID={`${id}-toolbar`} class="h-8 flex-row items-center">
        {values.variant === "inline" ? dialog : null}
      </View>
      <View testID={`${id}-editor`} class="relative h-40 overflow-hidden rounded-md border border-border bg-background">
        {editor ? (
          <CodeMirrorEditor
            value={goToLineDocument}
            onChange={() => undefined}
            onViewReady={(ref) => view.set(ref)}
            onViewDestroy={() => view.set(null)}
            label="Editor"
            enableSearch={false}
          />
        ) : null}
        {values.variant === "overlay" ? dialog : null}
      </View>
    </View>
  );
}

export function GoToLineDialogFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {goToLineDialogStates.map((state) => (
        <State state={state} />
      ))}
    </View>
  );
}
