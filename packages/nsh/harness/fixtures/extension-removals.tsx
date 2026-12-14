import { host, platform, signal, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { ExtensionRemovals } from "../../src/ui/extension-removals";
import { extensionRemovalsLocale, extensionRemovalsStates } from "../../src/ui/extension-removals.states";
import type { ExtensionRemovalsState } from "../../src/ui/extension-removals.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

function RemovalFrame({ state }: { state: ExtensionRemovalsState }) {
  const { id, width, direction, props, response } = state;
  const removals = signal(props.removals);
  let acknowledged: string | undefined;

  const handle = (action: "keep" | "remove", extension: string): Promise<boolean> => {
    probe(`${id}:${action}:${extension}`)();
    if (response === "pending") return new Promise(() => {});
    if (response === "failed") return Promise.resolve(false);
    acknowledged = extension;
    return Promise.resolve(true);
  };

  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <ExtensionRemovals
        {...props}
        testID={id}
        removals={removals()}
        keepSyncedExtension={(extension) => handle("keep", extension)}
        uninstallGuest={async (extension) => await handle("remove", extension)
          ? { ok: true }
          : { ok: false, code: "failed" }}
        reload={() => {
          probe(`${id}:reload`)();
          removals.set(removals()?.filter((removal) => removal.id !== acknowledged));
          acknowledged = undefined;
        }}
      />
    </View>
  );
}

export function ExtensionRemovalsFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  void showLocale(extensionRemovalsLocale);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased" style={{ direction: "ltr" }}>
      <If when={locale() === extensionRemovalsLocale}>
        {extensionRemovalsStates.map((state) => <RemovalFrame state={state} />)}
        <Toaster
          closeLabel={t("dialog.common.actions.close")}
          testIDs={{ "toast-1": "extension-removals-error" }}
        />
      </If>
    </View>
  );
}
