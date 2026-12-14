import { host, platform, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { BinaryArtifact } from "../../src/ui/binary-artifact";
import { binaryArtifactFrame, binaryArtifactLocale, binaryArtifactStates } from "../../src/ui/binary-artifact.states";
import { Button } from "../../src/ui/button";
import { probe } from "../probe";

function Action(props: { id: string; open?: boolean; disabled?: boolean }) {
  return (
    <Button
      testID={props.id}
      label={props.open ? t("sidebarFilesTree.menu.openInDefaultApp") : t("filesView.editor.saveFile")}
      onPress={probe(props.id)}
      disabled={props.disabled}
      size="sm"
      variant="outline"
      class="focus-visible:bg-btn-outline-bg-hover"
    />
  );
}

export function BinaryArtifactFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(binaryArtifactLocale);
  const { width: defaultWidth, height, gap, padding } = binaryArtifactFrame;
  return (
    <View testID="fixture" class="self-start items-start bg-background text-foreground antialiased" style={{ gap, padding }}>
      <If when={locale() === binaryArtifactLocale}>
        {binaryArtifactStates.map((row) => (
          <View class="flex-row" style={{ gap }}>
            {row.map(({ id, width = defaultWidth, direction, props, descriptionKey, actions }) => (
              <View testID={`${id}-frame`} style={{ width, height, direction: direction ?? "ltr" }}>
                <BinaryArtifact
                  testID={id}
                  {...props}
                  description={descriptionKey ? t(descriptionKey) : props.description}
                  download={actions === "download" ? <Action id={`${id}-download`} /> : actions && (
                    <>
                      <Action id={`${id}-download`} disabled />
                      <Action id={`${id}-open`} open />
                    </>
                  )}
                />
              </View>
            ))}
          </View>
        ))}
      </If>
    </View>
  );
}
