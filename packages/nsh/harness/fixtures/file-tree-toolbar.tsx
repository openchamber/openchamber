import { host, platform, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { FileTreeToolbar } from "../../src/ui/file-tree-toolbar";
import { fileTreeToolbarLocale, fileTreeToolbarStates } from "../../src/ui/file-tree-toolbar.states";
import { probe } from "../probe";

export function FileTreeToolbarFixture() {
  const showGitignored = signal<boolean | undefined>(undefined);
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(fileTreeToolbarLocale);

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background py-4 ps-60 pe-4 text-foreground">
      {fileTreeToolbarStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} class="items-end" style={{ width, direction }}>
          <FileTreeToolbar
            testID={id}
            {...props}
            showGitignored={showGitignored() ?? props.showGitignored}
            setFilesViewShowGitignored={(value) => {
              probe(`${id}:gitignored:${value}`)();
              showGitignored.set(value);
            }}
            onOpenDialog={(type, data) => probe(`${id}:${type}:${data.type}:${data.path}`)()}
            onPickFiles={(path) => probe(`${id}:upload:${path}`)()}
            onRefresh={probe(`${id}:refresh`)}
            onCollapseAll={probe(`${id}:collapse-all`)}
          />
        </View>
      ))}
    </View>
  );
}
