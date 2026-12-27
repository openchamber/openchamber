import { mount, signal, View } from "nsh";
import { Window } from "nsh/desktop";

import type { ToolPopupContent } from "@/components/chat/message/types";

import { probe } from "../../harness/probe";
import { ToolOutputDialog } from "../../src/ui/tool-output-dialog";

const picture = (name: string, blob?: Blob) => ({ blob, url: `https://pictures.test/${name}`, filename: name });
const gallery = [picture("first.png"), picture("second.png"), picture("third.png")];
const huge = picture("huge.png", new Blob([new Uint8Array(51 * 1024 * 1024)]));

function App() {
  const popup = signal<ToolPopupContent>({ open: false, title: "", content: "" });
  const show = (index: number) => popup.set({ open: true, title: "", content: "", image: { ...gallery[index], gallery, index } });
  return (
    <View class="flex-1 bg-background text-foreground">
      {gallery.map((_, index) => <View testID={`open-${index}`} role="button" class="h-10" onPress={() => show(index)} />)}
      <View testID="open-huge" role="button" class="h-10" onPress={() => popup.set({ open: true, title: "", content: "", image: huge })} />
      <ToolOutputDialog
        testID="viewer"
        popup={popup()}
        isMobile
        onOpenChange={(open) => popup.update((shown) => ({ ...shown, open }))}
        downloadImage={(item) => async () => probe(`download:${item.filename}`)()}
      />
    </View>
  );
}

mount(() => <Window id="main"><App /></Window>);
