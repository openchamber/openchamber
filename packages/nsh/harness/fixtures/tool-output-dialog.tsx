import { signal, View } from "nsh";

import { ToolOutputDialog } from "../../src/ui/tool-output-dialog";
import { TOOL_OUTPUT_FRAME, toolOutputDialogState } from "../../src/ui/tool-output-dialog.states";
import { probe } from "../probe";

function ToolOutputFrame(props: { unit: string }) {
  const state = toolOutputDialogState(props.unit);
  const open = signal(true);
  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={TOOL_OUTPUT_FRAME}>
      {state ? (
        <ToolOutputDialog
          testID={state.id}
          popup={{ ...state.popup, open: open() }}
          isMobile={false}
          onOpenChange={(next) => {
            probe(`${state.id}:open:${next}`)();
            open.set(next);
          }}
          downloadImage={(item) => () => {
            probe(`${state.id}:download:${item.filename ?? ""}`)();
            return Promise.resolve();
          }}
        />
      ) : null}
    </View>
  );
}

export const ToolOutputDialogFixture = () => <ToolOutputFrame unit="tool-output-dialog" />;
export const ToolOutputDialogInputFixture = () => <ToolOutputFrame unit="tool-output-dialog-input" />;
export const ToolOutputDialogEmptyFixture = () => <ToolOutputFrame unit="tool-output-dialog-empty" />;
export const ToolOutputDialogJsonFixture = () => <ToolOutputFrame unit="tool-output-dialog-json" />;
export const ToolOutputDialogLongJsonFixture = () => <ToolOutputFrame unit="tool-output-dialog-long-json" />;
export const ToolOutputDialogLongTextFixture = () => <ToolOutputFrame unit="tool-output-dialog-long-text" />;
export const ToolOutputDialogImageFixture = () => <ToolOutputFrame unit="tool-output-dialog-image" />;
export const ToolOutputDialogMermaidFixture = () => <ToolOutputFrame unit="tool-output-dialog-mermaid" />;
