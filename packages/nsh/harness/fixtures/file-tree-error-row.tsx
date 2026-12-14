import { host, platform, signal, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { FileTreeErrorRow } from "../../src/ui/file-tree-error-row";
import { fileTreeErrorRowLocale, fileTreeErrorRowMessageKey, fileTreeErrorRowStates } from "../../src/ui/file-tree-error-row.states";
import { probe } from "../probe";

export function FileTreeErrorRowFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const ready = signal(false);
  void showLocale(fileTreeErrorRowLocale).then((loaded) => ready.set(loaded));

  return (
    <>{ready() ? (
      <View testID="fixture" class="self-start items-start gap-3 bg-background px-4 pb-4 pt-12 text-foreground">
        {fileTreeErrorRowStates.map(({ id, width, viewportWidth, direction, depth, directory, message }) => (
          <View testID={`${id}-frame`} style={{ width, direction }}>
            <View class={viewportWidth ? "w-[480px]" : "w-full"}>
              <FileTreeErrorRow
                testID={id}
                depth={depth}
                directory={directory}
                message={message === fileTreeErrorRowMessageKey ? t(message) : message}
                viewportWidth={viewportWidth}
                onRefresh={(path) => probe(`${id}:onRefresh:${path}`)()}
              />
            </View>
          </View>
        ))}
      </View>
    ) : null}</>
  );
}
