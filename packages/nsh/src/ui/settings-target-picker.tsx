import { computed, context, platform, signal, Text, View, windowSize } from "nsh";
import type { JSX } from "nsh";
import type { NodeMark } from "@/lib/locations/nodes-store";
import type { SettingsTargetArea } from "@/lib/settings/machine-target";
import type { SettingsPageMeta } from "@/lib/settings/metadata";
import { refreshRecentGlobalSessions } from "@/stores/useGlobalSessionsStore";

import { t } from "../lib/i18n";
import { cx } from "./class-names";
import { textDirection } from "./composer-context-model";
import { DropdownMenu, DropdownMenuRadioGroup, DropdownMenuRadioItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { Tooltip } from "./tooltip";

export type SettingsTargetSelect = (area: SettingsTargetArea, machine: string | null, directory: string | null) => void | Promise<void>;

const SettingsTargetSelection = context<SettingsTargetSelect | null>(null);

export type SettingsTargetSelectionProviderProps = {
  children: JSX.Element;
  select?: SettingsTargetSelect;
  dialog?: JSX.Element;
};

export function SettingsTargetSelectionProvider(props: SettingsTargetSelectionProviderProps) {
  return (
    <SettingsTargetSelection.Provider value={props.select ?? null}>
      {props.children}
      {props.dialog}
    </SettingsTargetSelection.Provider>
  );
}

function MachineLabel(props: { machine: string | null; name: string }) {
  return (
    <>
      <Icon name={props.machine ? "server" : "computer"} class="size-3 shrink-0" />
      <Text class="min-w-0 shrink truncate" style={{ direction: textDirection(props.name) }}>{props.name}</Text>
    </>
  );
}

const PICKER_HINT_KEYS = {
  opencode: "settings.view.nav.machinePickerHint",
  library: "settings.view.nav.libraryMachinePickerHint",
  usage: "settings.usage.sidebar.machinePickerHint",
} as const;

const touch = platform.idiom === "phone" || platform.idiom === "pad";

export type SettingsMachineTarget = {
  machine?: string | null;
  pending?: boolean;
  hasMachines?: boolean;
  nodes?: readonly NodeMark[];
};

export type SettingsMachinePickerProps = SettingsMachineTarget & {
  area: SettingsTargetArea;
  testID?: string;
};

export function SettingsMachinePicker(props: SettingsMachinePickerProps) {
  const select = SettingsTargetSelection();
  const open = signal(false);
  const machine = () => props.machine ?? null;
  const shown = computed(() => Boolean(machine()) || props.hasMachines === true);
  const localName = () => t("settings.machines.thisComputer");
  const name = () =>
    props.pending ? t("common.loading") : (props.nodes ?? []).find((node) => node.id === machine())?.name || machine() || localName();
  const hint = () => t(PICKER_HINT_KEYS[props.area], { machine: name() });
  const choose = (id: string) => {
    if (id !== (machine() ?? "local")) void select?.(props.area, id === "local" ? null : id, null);
  };
  const itemID = (id: string | null) => (props.testID ? `${props.testID}-item-${id ?? "local"}` : undefined);
  const option = (id: string | null, row: () => { label: string; online: boolean }) => (
    <DropdownMenuRadioItem
      testID={itemID(id)}
      value={id ?? "local"}
      leading={<View class={cx("size-1.5 shrink-0 rounded-full", row().online ? "bg-status-success" : "bg-muted-foreground")} />}
      label={row().label}
      detail={row().online ? undefined : t("settings.view.nav.machineOffline")}
      detailClass="ps-2"
      disabled={!row().online}
      closeOnSelect
      class={cx("items-center", touch && "min-h-11")}
    />
  );
  return () =>
    shown() ? (
      <Tooltip side="top" sideOffset={6} triggerClass="min-w-0 shrink" content={hint()} testID={props.testID ? `${props.testID}-tooltip` : undefined}>
        <DropdownMenu
          align="end"
          contentClass="w-max min-w-44 max-w-80 normal-case tracking-normal font-normal"
          onOpenChange={(next) => {
            open.set(next);
            if (next && props.pending) void refreshRecentGlobalSessions();
          }}
          trigger={
            <View
              testID={props.testID}
              role="button"
              accessibilityLabel={hint()}
              class={cx(
                "relative -my-0.5 -me-1 min-w-0 flex-row items-center gap-1 rounded-md px-1 py-0.5 normal-case tracking-normal font-normal text-muted-foreground",
                "hover:bg-interactive-hover hover:text-foreground focus:bg-interactive-hover focus:text-foreground",
                open() && "bg-interactive-hover text-foreground",
              )}
            >
              <MachineLabel machine={machine()} name={name()} />
              <Icon name="arrow-down-s" class="-ms-0.5 size-3 shrink-0" />
            </View>
          }
        >
          <DropdownMenuRadioGroup value={machine() ?? "local"} onValueChange={(value) => choose(String(value))}>
            {option(null, () => ({ label: localName(), online: true }))}
            <Each of={props.nodes ?? []} key={(node) => node.id}>
              {(node) => option(node().id, () => ({ label: node().name || node().id, online: node().reach === "online" }))}
            </Each>
          </DropdownMenuRadioGroup>
        </DropdownMenu>
      </Tooltip>
    ) : null;
}

export type SettingsMachineMarkProps = {
  machine: string;
  node?: NodeMark | null;
  testID?: string;
};

export function SettingsMachineMark(props: SettingsMachineMarkProps) {
  return () => {
    const node = props.node;
    if (!node) return null;
    return (
      <View
        testID={props.testID}
        class="min-w-0 flex-row items-center gap-1 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-normal normal-case tracking-normal text-muted-foreground"
      >
        <Icon name="server" class="size-3 shrink-0" />
        <Text class="truncate">{node.name || props.machine}</Text>
      </View>
    );
  };
}

export type SettingsNavGroupProps = SettingsMachineTarget & {
  group: SettingsPageMeta["group"];
  first: boolean;
  mobile: boolean;
  children: JSX.Element;
  area?: SettingsTargetArea | null;
  testID?: string;
};

export function SettingsNavGroup(props: SettingsNavGroupProps) {
  const area = computed(() => props.area ?? null);
  const title = () => t(`settings.view.nav.group.${props.group}`);
  const headerTypeScale = () => {
    if (!props.mobile) return "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium";
    const label = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-semibold uppercase tracking-wide";
    return windowSize().width <= 1024 ? "text-[16px] leading-[23px] font-semibold uppercase tracking-wide" : label;
  };
  return (
    <View testID={props.testID} class="gap-0.5">
      <View
        testID={props.testID ? `${props.testID}-header` : undefined}
        class={cx(
          "flex-row items-center justify-between gap-1 px-3 pb-1 text-muted-foreground sm:px-2 sm:pb-0.5",
          headerTypeScale(),
          props.first ? "pt-1" : "pt-4 sm:pt-3",
        )}
      >
        {area() && props.hasMachines ? (
          <View class="shrink-0 items-start">
            <Text>{title()}</Text>
            <Text class="invisible h-0 overflow-hidden" accessibilityElementsHidden>
              {t(`settings.view.nav.group.${props.group === "opencode" ? "content" : "opencode"}`)}
            </Text>
          </View>
        ) : (
          <Text class="shrink-0">{title()}</Text>
        )}
        {area() ? (
          <SettingsMachinePicker
            area={area() ?? "opencode"}
            machine={props.machine}
            pending={props.pending}
            hasMachines={props.hasMachines}
            nodes={props.nodes}
            testID={props.testID ? `${props.testID}-picker` : undefined}
          />
        ) : null}
      </View>
      <View class="gap-0.5">{props.children}</View>
    </View>
  );
}
