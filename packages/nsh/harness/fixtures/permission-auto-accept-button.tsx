import { host, platform, signal, View } from "nsh";
import { nextPermissionMode } from "@/stores/utils/permissionAutoAccept";

import { showLocale } from "../../src/lib/i18n";
import { PermissionAutoAcceptButton } from "../../src/ui/permission-auto-accept-button";
import { permissionAutoAcceptButtonStates, permissionButtonIds, permissionFixtureLocale } from "../../src/ui/permission-auto-accept-button.states";
import { probe } from "../probe";

export function PermissionAutoAcceptButtonFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  const ready = signal(false);
  const shortcut = signal<string | undefined>("");
  void showLocale(permissionFixtureLocale).then((loaded) => ready.set(loaded));

  return () => ready() ? (
    <View testID="fixture" class="self-start items-center gap-3 bg-background px-4 pb-4 pt-16 text-foreground">
      {permissionAutoAcceptButtonStates.map(({ id, width, direction, props }) => {
        const mode = signal(props.permissionMode);
        const initiallyOpen = id === permissionButtonIds.pluginMissing && host.params.closed !== "true";
        const record = probe(`${id}:cycle`);
        return (
          <View
            testID={`${id}-frame`}
            class={`flex-row ${id === permissionButtonIds.pluginMissing ? "justify-center" : "justify-start"}`}
            style={{ width, direction }}
          >
            <PermissionAutoAcceptButton
              {...props}
              testID={id}
              ref={initiallyOpen ? (node) => node.focus() : undefined}
              defaultTooltipOpen={initiallyOpen}
              permissionMode={mode()}
              shortcut={shortcut()}
              handlePermissionModeCycle={() => {
                record();
                if (props.isInteractive && !props.modesLock) mode.set(nextPermissionMode(mode(), true));
                if (id === permissionButtonIds.narrow) shortcut.set(undefined);
                if (id === permissionButtonIds.vscode) shortcut.set("Alt + J");
              }}
            />
          </View>
        );
      })}
    </View>
  ) : null;
}
