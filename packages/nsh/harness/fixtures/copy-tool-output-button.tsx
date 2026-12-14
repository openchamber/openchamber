import { host, platform, signal, View } from "nsh";

import { CopyToolOutputButton } from "../../src/ui/copy-tool-output-button";
import { COPY_TOOL_OUTPUT_FAILURE, copyToolOutputButtonStates } from "../../src/ui/copy-tool-output-button.states";
import { Button } from "../../src/ui/button";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

const copyText = async (text: string) => {
  probe(`copy:${text}`)();
  return { ok: text !== COPY_TOOL_OUTPUT_FAILURE };
};

export function CopyToolOutputButtonFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  const [first] = copyToolOutputButtonStates;
  const output = signal(first.output);
  return (
    <View class="flex-1">
      <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
        {copyToolOutputButtonStates.map(({ id, direction, output: initial }) => (
          <View testID={`${id}-frame`} class="w-40 flex-row" style={{ direction }} onPress={probe(`${id}:row`)}>
            <CopyToolOutputButton testID={id} output={id === first.id ? output() : initial} copyTextToClipboard={copyText} />
          </View>
        ))}
        {host.params.interactive ? <Button testID="change-output" label="Change output" onPress={() => output.set(`${output()}\nmore`)} /> : null}
      </View>
      <Toaster />
    </View>
  );
}
