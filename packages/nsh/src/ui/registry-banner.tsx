import { signal, Text, View } from "nsh";
import type { RegistryResult, usePluginsStore } from "@/stores/usePluginsStore";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { toast } from "./toast";

type RegistryBannerProps = {
  entryId: string;
  registryKey: string;
  registryInfo?: Readonly<Record<string, RegistryResult>>;
  updateToLatest?: ReturnType<typeof usePluginsStore.getState>["updateToLatest"];
  testID?: string;
};

const INVALID_DESCRIPTION = {
  "npm-missing-version": "settings.plugins.registry.banner.invalid.missingVersion",
  "npm-missing-package": "settings.plugins.registry.banner.invalid.missingPackage",
  "npm-malformed": "settings.plugins.registry.banner.invalid.malformed",
  "path-missing": "settings.plugins.registry.banner.invalid.pathMissing",
  "path-unreadable": "settings.plugins.registry.banner.invalid.pathUnreadable",
} as const;

export function RegistryBanner(props: RegistryBannerProps) {
  const updating = signal(false);
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;

  async function update(latest: string) {
    if (updating()) return;
    const { entryId, updateToLatest } = props;
    const success = t("settings.plugins.toast.updatedToLatest", { version: latest });
    const failure = t("settings.plugins.toast.refreshFailed");
    updating.set(true);
    try {
      const result = await updateToLatest?.(entryId);
      if (result?.ok) {
        toast.success(success);
      } else {
        toast.error(failure);
      }
    } finally {
      updating.set(false);
    }
  }

  return () => {
    const info = props.registryInfo?.[props.registryKey];
    if (!info || info.kind === "path-ok" || info.kind === "git-ok") return null;
    if (info.kind === "npm-ok" && (!info.hasUpdate || !info.latestVersion)) return null;

    const latest = info.kind === "npm-ok" ? info.latestVersion : null;
    const current = info.kind === "npm-ok" ? info.currentVersion ?? "" : "";
    const network = info.kind === "npm-network";
    const warning = info.kind === "path-unreadable";
    const icon = latest ? "arrow-up" : network ? "cloud-off" : warning ? "alert" : "error-warning";
    const color = latest ? "text-status-success" : network ? "text-muted-foreground" : warning ? "text-status-warning" : "text-status-error";
    const description = () => {
      if (info.kind === "npm-ok") {
        return t("settings.plugins.registry.banner.updateAvailable.description", { current, latest: latest ?? "" }).trimStart();
      }
      if (info.kind === "npm-network") return t("settings.plugins.registry.badge.network.tooltip");
      return t(INVALID_DESCRIPTION[info.kind]);
    };

    return (
      <View testID={props.testID} class="flex-row items-start gap-3 rounded-[7px] bg-oc-tile p-3">
        <Icon testID={part("icon")} name={icon} class={`size-5 shrink-0 mt-0.5 ${color}`} />
        <View class="flex-1 min-w-0">
          {network ? null : (
            <Text testID={part("title")} class={`text-start text-[16px] leading-[24px] ${color}`}>
              {latest
                ? t("settings.plugins.registry.banner.updateAvailable.title")
                : t("settings.plugins.registry.banner.invalid.title")}
            </Text>
          )}
          <Text testID={part("description")} class={`text-start text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground ${network ? "" : "mt-0.5"}`}>
            {description()}
          </Text>
        </View>
        {latest ? (
          <Button
            testID={part("action")}
            variant="default"
            size="sm"
            class={FOCUS_FILL}
            label={t("settings.plugins.registry.banner.updateAvailable.action", { latest })}
            disabled={updating()}
            onPress={() => void update(latest)}
          />
        ) : null}
      </View>
    );
  };
}
