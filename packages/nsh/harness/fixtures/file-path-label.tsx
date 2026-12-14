import { host, platform, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { FilePathLabel } from "../../src/ui/file-path-label";
import { filePathLabelStates } from "../../src/ui/file-path-label.states";
import { Icon } from "../../src/ui/icon";
import { probe } from "../probe";

export function FilePathLabelFixture() {
  if (host.params.reportPlatform === "true") probe(platform.os)();

  return (
    <View
      testID="fixture"
      class="self-start items-start gap-3 bg-background p-4 text-[16px] leading-6 text-foreground antialiased"
      style={{ width: 352, maxWidth: "100%" }}
    >
      {filePathLabelStates.map(({ id, width, direction, props, trailing, localizedTitle }) => (
        <View testID={`${id}-frame`} class="flex-row max-w-full" style={{ width, direction: direction ?? "ltr" }}>
          <FilePathLabel
            testID={id}
            {...props}
            title={localizedTitle ? t("filesView.editor.copyFilePathTitle", { path: props.path }) : props.title}
            trailing={trailing ? <Icon testID={`${id}-trailing`} name="file-copy" class="size-3" /> : undefined}
          />
        </View>
      ))}
    </View>
  );
}
