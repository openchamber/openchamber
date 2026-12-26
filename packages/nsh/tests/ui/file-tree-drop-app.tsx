import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";
import { FileDropZone } from "openchamber-native";

import { createFileTreeDrop, fileTreeDropZone } from "../../src/ui/file-tree-drop";

function FileTreeDropApp() {
  const uploaded = signal("nothing yet");
  const rowsSeen = signal(0);
  const drop = createFileTreeDrop({
    scope: () => ({ directory: "/work", panelDirectory: "/work" }),
    canUpload: () => true,
    isUploading: () => false,
    hasTouchOnlyPointer: () => false,
    confirmMove: () => false,
    uploadFiles: async (directory, files) => { uploaded.set(`${directory}: ${files.map(({ name, size }) => `${name} ${size}`).join()}`); },
    expandPath: () => undefined,
    refreshDirectory: async () => undefined,
    reportMoveFailure: () => undefined,
  });
  function Row() {
    rowsSeen.update((seen) => seen + 1);
    return (
      <FileDropZone testID="row" class="h-10" {...fileTreeDropZone(drop, () => "/work/src")}>
        <Text>src</Text>
      </FileDropZone>
    );
  }
  return (
    <FileDropZone testID="tree" class="h-60 w-60" {...fileTreeDropZone(drop, () => "/work")}>
      {drop.readingDirectory === null ? <Row /> : null}
      <View><Text>{uploaded()}</Text></View>
      <Text>{`rows made: ${rowsSeen()}`}</Text>
    </FileDropZone>
  );
}

mount(() => <FileTreeDropApp />);
