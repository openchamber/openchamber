import { mount, Text, View } from "nsh";

import { t } from "../../../../../../src/lib/i18n";
import { useFileClipboard } from "../../../../../../src/ported/components/views/files/view/useFileClipboard";
import { useHook } from "../../../../../../src/state/hooks/use-hook";
import { Toaster } from "../../../../../../src/ui/sonner";

function Fixture() {
  const clipboard = useHook(() => useFileClipboard({
    fileDocument: { fileContent: "const a = 1;\n" },
    fileKinds: { displaySelectedPath: "src/a.ts" },
    t,
  }));
  const button = (id: string, press: () => Promise<void>) => (
    <View testID={id} role="button" onPress={() => void press()}><Text>{id}</Text></View>
  );
  return (
    <View class="h-[600px] w-[800px]">
      {button("path-button", () => clipboard().copyPath(false))}
      {button("path-menu", () => clipboard().copyPath(true))}
      {button("contents-button", () => clipboard().copyContents(false))}
      {button("contents-menu", () => clipboard().copyContents(true))}
      <Text testID="path-mark">{clipboard().copiedPath ? "path: check" : "path: copy"}</Text>
      <Text testID="contents-mark">{clipboard().copiedContent ? "contents: check" : "contents: copy"}</Text>
      <Toaster />
    </View>
  );
}

mount(Fixture);
