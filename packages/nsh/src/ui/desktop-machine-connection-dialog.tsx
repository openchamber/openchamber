import { signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import { t } from "../lib/i18n";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./dialog/dialog";
import { SettingsChipGroup } from "./settings-section";
import { SettingsStackedPanels } from "./settings-stacked-panels";

const methods = ["pairing", "address", "ssh"] as const;
export type DesktopConnectionMethod = (typeof methods)[number];

export type DesktopMachineConnectionDialogProps = {
  method: DesktopConnectionMethod | null;
  onSelect: (method: DesktopConnectionMethod) => void;
  onClose: () => void;
  importing: boolean;
  saving: boolean;
  children: (method: DesktopConnectionMethod) => JSX.Element;
  testID?: string;
};

const methodLabel = (method: DesktopConnectionMethod) =>
  method === "pairing" ? t("settings.machines.add.pairing") : method === "address" ? t("settings.machines.add.password") : t("settings.machines.add.ssh");

const methodHelp = (method: DesktopConnectionMethod) =>
  method === "pairing"
    ? t("settings.machines.devices.pairingHelp")
    : method === "address"
      ? t("settings.machines.add.desktop.address")
      : t("settings.machines.add.desktop.ssh");

export function DesktopMachineConnectionDialog(props: DesktopMachineConnectionDialogProps) {
  const lastMethod = signal<DesktopConnectionMethod | null>(props.method);
  const shown = () => {
    const method = props.method;
    if (method !== null && method !== untracked(lastMethod)) lastMethod.set(method);
    return method ?? untracked(lastMethod) ?? "pairing";
  };
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  return (
    <Dialog
      open={props.method !== null}
      onOpenChange={(open) => {
        if (!open && !props.importing) props.onClose();
      }}
    >
      <DialogContent testID={props.testID} class="sm:max-w-lg" accessibilityDescription={t("settings.machines.description")} closeOnEscape={!props.importing} closeOnBackdropPress={!props.importing}>
        <DialogHeader>
          <DialogTitle>{t("settings.machines.add.title")}</DialogTitle>
        </DialogHeader>
        <View class="gap-4">
          <SettingsChipGroup
            testID={part("methods")}
            value={shown()}
            accessibilityLabel={t("settings.machines.add.method")}
            options={methods.map((value) => ({ value, label: methodLabel(value), disabled: props.importing || props.saving, testID: part(`methods-${value}`) }))}
            onChange={(value: DesktopConnectionMethod) => {
              if (props.method !== value) props.onSelect(value);
            }}
          />
          <SettingsStackedPanels
            focusOnShow
            active={shown()}
            panels={methods.map((value) => [
              value,
              () => <View testID={part(`panel-${value}`)} class="gap-4">
                <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{methodHelp(value)}</Text>
                {props.children(value)}
              </View>,
            ])}
          />
        </View>
      </DialogContent>
    </Dialog>
  );
}
