import { signal, View } from "nsh";

import { findRuntimeMatches, resolveLoadState, resolveUpdateFlag } from "@/components/sections/plugins/pluginLoadState";
import type { PluginPackageUpdate } from "@/stores/usePluginsStore";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { PluginStatusBanner } from "../../src/ui/plugin-status-banner";
import type { PluginStatusBannerProps } from "../../src/ui/plugin-status-banner";
import {
  BANNER_LOCALE, BANNER_NAME, pluginStatusBannerColumns, RETRIED_RUNTIME, UPDATE_ERROR,
} from "../../src/ui/plugin-status-banner.states";
import type { PluginStatusBannerState } from "../../src/ui/plugin-status-banner.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

function Frame({ state }: { state: PluginStatusBannerState }) {
  const { id, width, direction, target } = state;
  const runtime = signal(state.runtime);
  const packageUpdate = signal<PluginPackageUpdate | null>(state.packageUpdate ?? null);
  const status = (): PluginStatusBannerProps["runtimeStatus"] => {
    const snapshot = runtime();
    if (snapshot.kind === "idle") return undefined;
    if (snapshot.kind !== "ready" || !target) return { kind: "unknown" };
    const matched = findRuntimeMatches(target, snapshot.plugins);
    return { kind: "known", load: resolveLoadState(matched), update: resolveUpdateFlag(matched) };
  };
  const retry = probe(`${id}:retry`);
  const loadRuntime = async () => {
    retry();
    runtime.set(RETRIED_RUNTIME);
    return true;
  };
  const updatePackage = async (spec: string) => {
    probe(`${id}:install:${spec}`)();
    if (state.updateResult === "pending") {
      packageUpdate.set({ kind: "running" });
      return new Promise<boolean>(() => {});
    }
    if (state.updateResult === "failed") {
      packageUpdate.set({ kind: "failed", error: UPDATE_ERROR });
      return false;
    }
    runtime.set(RETRIED_RUNTIME);
    packageUpdate.set(null);
    return true;
  };
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <PluginStatusBanner testID={id} target={target} name={BANNER_NAME} runtimeStatus={status()} packageUpdate={packageUpdate()}
        loadRuntime={loadRuntime} updatePackage={updatePackage} />
    </View>
  );
}

export function PluginStatusBannerFixture() {
  void showLocale(BANNER_LOCALE);
  return () => locale() === BANNER_LOCALE ? (
    <>
      <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground">
        {pluginStatusBannerColumns.map((column) => (
          <View class="items-start gap-3">
            {column.map((state) => <Frame state={state} />)}
          </View>
        ))}
      </View>
      <Toaster closeLabel={t("dialog.common.actions.close")} />
    </>
  ) : null;
}
