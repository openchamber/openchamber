import { Text, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { select } from "../state/bind";
import { FileTypeIcon } from "../ui/file-type-icon";

export function FooterChangedFiles(props: { paths: () => string[] | undefined; directory?: () => string }) {
  const show = select(useUIStore, (state) => state.showTurnChangedFiles);
  return (
    <If when={show() && props.paths()?.length}>
      <View class="min-w-0 flex-row flex-wrap items-center gap-1.5">
        <Each of={props.paths()} key={(path) => path}>
          {(path) => (
            <View role="button" accessibilityLabel={path()} class="h-8 min-w-0 max-w-full flex-row items-center gap-1.5 rounded-md px-2 hover:bg-interactive-hover"
              onPress={() => {
                const directory = props.directory?.();
                if (directory) useUIStore.getState().openContextDiff(directory, path());
              }}>
              <FileTypeIcon filePath={path()} class="size-3.5" />
              <Text class="min-w-0 shrink truncate text-[12.5px] text-muted-foreground">{path().split("/").at(-1) || path()}</Text>
            </View>
          )}
        </Each>
      </View>
    </If>
  );
}
