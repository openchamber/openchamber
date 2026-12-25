import { computed, Text, View } from "nsh";

import type { useExternalOpenCodePlugin } from "@/hooks/useExternalOpenCodePlugin";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";

export type ExternalOpenCodePluginStatus = NonNullable<ReturnType<typeof useExternalOpenCodePlugin>["status"]>;

export type ExternalOpenCodePluginBannerProps = {
  refreshKey?: number;
  status?: ExternalOpenCodePluginStatus | null;
  busy?: boolean;
  justAddedPath?: string | null;
  copyPath?: () => void | Promise<void>;
  addToGlobalConfig?: () => void | Promise<void>;
  removeFromGlobalConfig?: () => void | Promise<void>;
  testID?: string;
};

const BANNER = "w-full max-w-[44rem] rounded-[9px] p-3";
const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

export function ExternalOpenCodePluginBanner(props: ExternalOpenCodePluginBannerProps) {
  const registeredPath = computed(() => props.justAddedPath ?? (props.status?.inGlobalConfig ? props.status.globalConfigPath : null));
  const warning = computed(() => !props.justAddedPath && registeredPath() !== null && props.status?.loadedInDirectory === false);
  const display = computed(() => {
    const status = props.status;
    if (!status || status.delivery === "file" || status.delivery === "restart") return "hidden";
    if (status.delivery === "remote") return "remote";
    return registeredPath() === null && status.loadedInDirectory === true ? "hidden" : "local";
  });
  const message = () => {
    const path = registeredPath();
    if (props.justAddedPath) return t("settings.openchamber.externalPlugin.added", { path: props.justAddedPath });
    if (warning() && path !== null) return t("settings.openchamber.externalPlugin.notLoaded", { path });
    if (path) return t("settings.openchamber.externalPlugin.inGlobal", { path });
    return t("settings.openchamber.externalPlugin.notice");
  };
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const copyLabel = () => t("settings.openchamber.externalPlugin.copyPath");

  return () => {
    const state = display();
    if (state === "hidden") return null;
    if (state === "remote") {
      return (
        <Text testID={props.testID} class={`${BANNER} ${META} bg-status-info/10 text-status-info`}>
          {t("settings.openchamber.externalPlugin.remote")}
        </Text>
      );
    }
    return (
      <View testID={props.testID} class={`${BANNER} gap-2 ${warning() ? "bg-status-warning/10" : "bg-status-info/10"}`}>
        <View class="flex-row flex-wrap items-center justify-between gap-2">
          <Text
            testID={id("message")}
            class={`${META} min-w-0 grow shrink basis-64 ${warning() ? "text-status-warning" : "text-status-info"}`}
          >
            {message()}
          </Text>
          <View class="ms-auto flex-row flex-wrap items-center gap-2">
            <Button
              testID={id(registeredPath() ? "remove" : "add")}
              size="sm"
              variant={registeredPath() ? "outline" : "default"}
              disabled={props.busy ?? false}
              class={FOCUS_FILL}
              onPress={() => {
                if (props.busy) return;
                if (registeredPath()) void props.removeFromGlobalConfig?.();
                else void props.addToGlobalConfig?.();
              }}
              label={registeredPath() ? t("settings.openchamber.externalPlugin.remove") : t("settings.openchamber.externalPlugin.add")}
            />
          </View>
        </View>
        {props.status?.pluginPath ? (
          <View class="flex-row flex-wrap items-center gap-2">
            <Text testID={id("path")} class="min-w-0 flex-1 break-all rounded-[9px] bg-background/60 px-2 py-1 font-mono text-[12px] leading-[16px] text-foreground">
              {props.status.pluginPath}
            </Text>
            <Button
              testID={id("copy")}
              size="sm"
              variant="ghost"
              class={`h-7 px-2 ${FOCUS_FILL}`}
              accessibilityLabel={copyLabel()}
              onPress={() => void props.copyPath?.()}
            >
              <Icon name="file-copy" class="me-1 size-3.5" />
              <Text>{copyLabel()}</Text>
            </Button>
          </View>
        ) : null}
      </View>
    );
  };
}
