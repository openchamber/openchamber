import { View } from "nsh";

import { FileTreeFallbackList } from "../../src/ui/file-tree-fallback-list";
import { fileTreeFallbackListStates } from "../../src/ui/file-tree-fallback-list.states";
import { probe } from "../probe";

export function FileTreeFallbackListFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {fileTreeFallbackListStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <FileTreeFallbackList
            testID={id}
            {...props}
            openedMatch={null}
            onOpenMatch={async (match) => probe(`${id}:match:${match.path}`)()}
            onOpenFile={async (node, options) => probe(`${id}:open:${node.relativePath ?? node.path}:${options?.pin ? "pin" : "preview"}`)()}
            onRefreshRoot={async () => probe(`${id}:refresh`)()}
          />
        </View>
      ))}
    </View>
  );
}
