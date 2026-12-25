import { Text, untracked, View } from "nsh";
import type { Accessor, JSX } from "nsh";

import { panelContentDirectory } from "@/lib/spaces/space-creation-requests";
import type { DraftSpaceTarget } from "@/lib/spaces/space-creation-requests";

import { t } from "../lib/i18n";
import { BrowserPane } from "./browser-pane";
import { SpacePreparing } from "./space-preparing";

export type MobileBrowserSurfaceProps = {
  visible: boolean;
  registerBackHandler: (handler: (() => boolean) | null) => void;
  effectiveDirectory?: string;
  draftSpace?: DraftSpaceTarget | null;
  previewIsolation?: boolean | null;
  renderPane?: (pane: { directory: string; siteDirectory: string; visible: Accessor<boolean>; testID?: string }) => JSX.Element;
  testID?: string;
};

export function MobileBrowserSurface(props: MobileBrowserSurfaceProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const siteDirectory = () => panelContentDirectory(props.draftSpace ?? null, props.effectiveDirectory) ?? "";
  return () => {
    if (props.previewIsolation === undefined || props.previewIsolation === null) return null;
    if (!props.previewIsolation) {
      return (
        <View testID={props.testID} class="h-full items-center justify-center p-6">
          <Text testID={id("unsafe")} class="text-center text-[12px] leading-[17px] text-muted-foreground">
            {t("contextPanel.browser.unsafeWebView")}
          </Text>
        </View>
      );
    }
    if (props.draftSpace?.kind === "preparing") return <SpacePreparing testID={props.testID} />;
    return (
      <View testID={props.testID} class="relative h-full min-h-0 w-full">
        <Each of={[siteDirectory()]} key={(directory) => directory}>
          {(directory) => props.renderPane?.({
            directory: untracked(() => props.effectiveDirectory) ?? "",
            siteDirectory: untracked(directory),
            visible: () => props.visible,
            testID: id("pane"),
          }) ?? (
            <BrowserPane
              testID={id("pane")}
              initialUrl=""
              directory={props.effectiveDirectory ?? ""}
              siteDirectory={directory()}
              tabID="mobile-preview"
              ownerSessionId={null}
              showHome
              registerBackHandler={props.registerBackHandler}
              visible={props.visible}
            />
          )}
        </Each>
      </View>
    );
  };
}
