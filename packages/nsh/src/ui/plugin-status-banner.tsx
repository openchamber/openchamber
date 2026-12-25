import { Text, View } from "nsh";

import type { PluginLoadState, PluginRuntimeTarget, PluginUpdateFlag } from "@/components/sections/plugins/pluginLoadState";
import type { PluginPackageUpdate } from "@/stores/usePluginsStore";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { Spinner } from "./spinner";
import { toast } from "./toast";

type RuntimeStatus = { kind: "loading" } | { kind: "unknown" }
  | { kind: "known"; load: PluginLoadState; update: PluginUpdateFlag };

export type PluginStatusBannerProps = {
  target: PluginRuntimeTarget | null;
  name: string;
  runtimeStatus?: RuntimeStatus;
  packageUpdate?: PluginPackageUpdate | null;
  loadRuntime?: () => Promise<boolean>;
  updatePackage?: (target: string) => Promise<boolean>;
  testID?: string;
};

const TILE = "flex-row items-start gap-3 rounded-[7px] bg-oc-tile p-3";
const GLYPH = "size-5 shrink-0 mt-0.5 tint-current";
const TITLE = "text-start text-[16px] leading-[24px]";
const DETAIL = "text-start text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const ERROR = `${DETAIL} font-mono text-foreground whitespace-pre-wrap break-words`;

function LoadBlock(props: { load: PluginLoadState; testID?: string }) {
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  return () => {
    const load = props.load;
    switch (load.kind) {
      case "active":
        return (
          <View testID={props.testID} class="flex-row items-center gap-1.5 text-muted-foreground">
            <Icon name={"checkbox-circle"} class="size-4 text-status-success" />
            <Text class="min-w-0 shrink text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">
              {load.version
                ? t("settings.plugins.status.loadedVersion", { version: load.version })
                : t("settings.plugins.status.loaded")}
            </Text>
          </View>
        );
      case "notReported":
        return (
          <View testID={props.testID} class={TILE}>
            <Icon name={"time"} class={`${GLYPH} text-muted-foreground`} />
            <View class="flex-1 min-w-0">
              <Text testID={part("title")} class={`${TITLE} text-foreground`}>{t("settings.plugins.status.notReported.title")}</Text>
              <Text testID={part("description")} class={`${DETAIL} mt-0.5 text-muted-foreground`}>
                {t("settings.plugins.status.notReported.description")}
              </Text>
            </View>
          </View>
        );
      case "failed":
        return (
          <View testID={props.testID} class={TILE}>
            <Icon name={"error-warning"} class={`${GLYPH} text-status-error`} />
            <View class="flex-1 min-w-0">
              <Text testID={part("title")} class={`${TITLE} text-status-error`}>{t("settings.plugins.status.failed.title")}</Text>
              <Text testID={part("description")} class={`${ERROR} mt-1`} style={{ direction: "ltr", writingDirection: "ltr", textAlign: "left" }}>
                {load.error}
              </Text>
              {load.ref ? (
                <Text testID={part("reference")} class={`${DETAIL} mt-1 text-muted-foreground`}>
                  {t("settings.plugins.status.failed.ref", { ref: load.ref })}
                </Text>
              ) : null}
            </View>
          </View>
        );
    }
  };
}

export function PluginStatusBanner(props: PluginStatusBannerProps) {
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const isUpdating = () =>
    (props.runtimeStatus?.kind === "known" && props.runtimeStatus.update === "updating") ||
    props.packageUpdate?.kind === "running";
  const handleUpdate = async (target: string) => {
    if (isUpdating() || !props.updatePackage) return;
    const name = props.name;
    const success = t("settings.plugins.update.toast.done", { name });
    const failure = t("settings.plugins.update.toast.failed", { name });
    const ok = await props.updatePackage(target);
    if (ok) toast.success(success);
    else toast.error(failure);
  };
  const updateError = () => {
    const update = props.packageUpdate;
    return update?.kind === "failed" ? (
      <>
        <Text testID={part("update-error")} class={`${DETAIL} mt-2 text-status-error`}>
          {t("settings.plugins.update.failed.title")}
        </Text>
        <Text testID={part("update-detail")} class={`${ERROR} mt-0.5`}>{update.error}</Text>
      </>
    ) : null;
  };

  return () => {
    const status = props.runtimeStatus;
    if (!status || status.kind === "loading") return null;
    if (status.kind === "unknown" || !props.target) {
      return (
        <View testID={props.testID} class={TILE}>
          <Icon name={"question"} class={`${GLYPH} text-muted-foreground`} />
          <View class="flex-1 min-w-0">
            <Text testID={part("title")} class={`${TITLE} text-foreground`}>{t("settings.plugins.status.unknown.title")}</Text>
            <Text testID={part("description")} class={`${DETAIL} mt-0.5 text-muted-foreground`}>
              {t("settings.plugins.status.unknown.description")}
            </Text>
          </View>
          <Button
            testID={part("retry")}
            variant="outline"
            size="sm"
            class={FOCUS_FILL}
            onPress={() => void props.loadRuntime?.()}
            label={t("settings.plugins.status.retry")}
          />
        </View>
      );
    }

    const packageTarget = props.target.kind === "package" ? props.target.target : null;
    const updateLabel = () => isUpdating()
      ? t("settings.plugins.update.running")
      : t("settings.plugins.update.action");
    return (
      <View testID={props.testID} class="gap-3">
        <LoadBlock testID={part("load")} load={status.load} />
        <If when={packageTarget !== null && (status.update !== "none" || props.packageUpdate != null)}>
          <View testID={part("update")} class={TILE}>
            <Icon name={"arrow-up"} class={`${GLYPH} text-status-success`} />
            <View class="flex-1 min-w-0">
              <Text testID={part("update-title")} class={`${TITLE} text-status-success`}>{t("settings.plugins.update.available.title")}</Text>
              <Text testID={part("update-description")} class={`${DETAIL} mt-0.5 text-muted-foreground`}>
                {t("settings.plugins.update.available.description")}
              </Text>
              {updateError()}
            </View>
            <Button
              testID={part("install")}
              size="sm"
              class={isUpdating() ? `${FOCUS_FILL} px-2` : FOCUS_FILL}
              accessibilityLabel={updateLabel()}
              disabled={isUpdating()}
              onPress={() => { if (packageTarget) void handleUpdate(packageTarget); }}
            >
              <If when={isUpdating()}><Spinner testID={part("spinner")} /></If>
              <Text>{updateLabel()}</Text>
            </Button>
          </View>
        </If>
      </View>
    );
  };
}
