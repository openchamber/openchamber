import { Scroll, Text, View } from "nsh";

import type { SettingsTargetArea } from "@/lib/settings/machine-target";

import { t, translate } from "../lib/i18n";
import { Button } from "./button";
import { ContentState } from "./content-state";
import { Icon } from "./icon";
import { MachineUpdateCall } from "./machine-update-action";
import { SettingsProjectSelector } from "./settings-project-selector";
import type { SettingsProjectSelectorProps } from "./settings-project-selector";

export type MachineUnavailableReason = "offline" | "outdated" | "forbidden" | "checkout" | "failed";

export type SettingsMachineUnavailableProps = {
  area: SettingsTargetArea;
  machine: string | null;
  name: string;
  reason: MachineUnavailableReason;
  onRetry: () => void;
  onSelectTarget?: (area: SettingsTargetArea, machine: string | null, directory: string | null) => void;
  projectSelector?: SettingsProjectSelectorProps;
  testID?: string;
};

const COPY = {
  offline: { title: "settings.machineUnavailable.offline.title", description: "settings.machineUnavailable.offline.description" },
  outdated: { title: "settings.machineUnavailable.outdated.title", description: "settings.machineUnavailable.outdated.description", usage: "settings.machineUnavailable.outdated.usageDescription" },
  forbidden: { title: "settings.machineUnavailable.forbidden.title", description: "settings.machineUnavailable.forbidden.description", usage: "settings.machineUnavailable.forbidden.usageDescription" },
  checkout: { title: "settings.machineUnavailable.checkout.title", description: "settings.machineUnavailable.checkout.description" },
  failed: { title: "settings.machineUnavailable.failed.title", description: "settings.machineUnavailable.failed.description" },
} as const;

export function SettingsMachineUnavailable(props: SettingsMachineUnavailableProps) {
  const part = (suffix: string) => props.testID ? `${props.testID}-${suffix}` : undefined;
  const title = () => props.reason === "checkout" && !props.machine
    ? t("settings.machineUnavailable.checkout.titleLocal")
    : translate(COPY[props.reason].title, { machine: props.name });
  const description = () => {
    const copy = COPY[props.reason];
    return translate(props.area === "usage" && "usage" in copy ? copy.usage : copy.description, { machine: props.name });
  };
  return (
    <Scroll testID={props.testID} class="h-full min-h-0 flex-1" contentClass="grow flex-col">
      {props.reason === "checkout" ? (
        <SettingsProjectSelector
          area={props.area}
          target={props.projectSelector?.target}
          projectChoices={props.projectSelector?.projectChoices}
          activeCheckout={props.projectSelector?.activeCheckout}
          theme={props.projectSelector?.theme}
          isVSCode={props.projectSelector?.isVSCode}
          desktopTriggerGlyphClass={props.projectSelector?.desktopTriggerGlyphClass}
          onSelectTarget={props.onSelectTarget}
          className="w-56 max-w-full px-4 pt-3"
          testID={part("project")}
        />
      ) : null}
      <View class="my-auto shrink-0" accessibilityLiveRegion="polite">
        <ContentState
          testID={part("content")}
          class="h-auto flex-none"
          title={title()}
          description={description()}
          icon={
            <View testID={part("icon")} class="size-12 items-center justify-center rounded-xl bg-foreground/[0.04] text-muted-foreground">
              <Icon name={props.machine ? "server" : "computer"} class="size-6" />
            </View>
          }
          actions={
            <>
              {props.machine && (props.reason === "outdated" || props.reason === "offline") ? <MachineUpdateCall machineId={props.machine} /> : null}
              <Button testID={part("retry")} size="sm" variant="outline" accessibilityLabel={t("settings.machineUnavailable.retry")} onPress={props.onRetry}>
                <Icon name="refresh" class="size-4" />
                <Text>{t("settings.machineUnavailable.retry")}</Text>
              </Button>
              {props.machine ? (
                <Button testID={part("local")} size="sm" variant="ghost" accessibilityLabel={t("settings.machineUnavailable.useThisComputer")} onPress={() => props.onSelectTarget?.(props.area, null, null)}>
                  <Icon name="computer" class="size-4" />
                  <Text>{t("settings.machineUnavailable.useThisComputer")}</Text>
                </Button>
              ) : null}
            </>
          }
        />
      </View>
    </Scroll>
  );
}
