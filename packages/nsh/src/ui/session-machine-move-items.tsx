import { Text, View } from "nsh";
import type { JSX } from "nsh";

import type { openMachineWorkDialog } from "@/components/machine-work/machineWorkDialogState";
import type { NodeMark } from "@/lib/locations/nodes-store";

import { t } from "../lib/i18n";
import type { DropdownMenuItemProps } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";

type Machine = Pick<NodeMark, "id" | "name" | "reach">;
type ItemSlot = (props: DropdownMenuItemProps) => JSX.Element;

export type SessionMachineMoveItemsProps = {
  Item: ItemSlot;
  directory: string;
  source: string | null;
  projectLabel: string;
  sessionId: string;
  title: string;
  machines?: readonly Machine[];
  holding?: ReadonlySet<string>;
  openMachineWorkDialog?: typeof openMachineWorkDialog;
  testID?: string;
};

const icon = () => <Icon name="server" class="me-1 size-3.5 text-muted-foreground" />;

export function SessionMachineMoveItems(props: SessionMachineMoveItemsProps) {
  const Item = props.Item;
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const section = () => t("machineWork.move.otherMachines");
  const localLabel = () => t("settings.machines.thisComputer");
  const move = (machineId: string) => {
    props.openMachineWorkDialog?.({
      kind: "move-session", sessionId: props.sessionId, title: props.title, source: props.source, machineId,
    });
  };
  const missing = (machineId: string) => props.source === null && !props.holding?.has(machineId);

  return (
    <View testID={props.testID} role="group" accessibilityLabel={section()} class="mt-1">
      <View testID={id("heading")} accessibilityElementsHidden class="px-2 py-1">
        <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{section()}</Text>
      </View>
      {props.source ? (
        <Item testID={id("local")} accessibilityLabel={localLabel()} onSelect={() => move("local")}>
          {icon()}
          <Text>{localLabel()}</Text>
        </Item>
      ) : null}
      {props.machines?.filter((machine) => machine.id !== props.source).map((machine) => {
        const unavailable = machine.reach !== "online";
        const name = () => machine.name || t("sessions.sidebar.grouping.machineUnnamed");
        const status = () => [
          missing(machine.id) ? t("machineWork.move.projectMissing") : null,
          unavailable ? t("machineWork.picker.offline") : null,
        ].filter(Boolean).join(" · ");
        return (
          <Item
            testID={id(machine.id)}
            disabled={unavailable}
            accessibilityLabel={status() ? `${name()} ${status()}` : name()}
            onSelect={() => {
              if (unavailable) return;
              if (missing(machine.id)) {
                props.openMachineWorkDialog?.({
                  kind: "use-project",
                  directory: props.directory,
                  label: props.projectLabel,
                  machineId: machine.id,
                  next: { kind: "move", sessionId: props.sessionId, title: props.title },
                });
              } else {
                move(machine.id);
              }
            }}
          >
            {icon()}
            <Text class="min-w-0 shrink truncate" style={{ writingDirection: "auto" }}>{name()}</Text>
            {unavailable || missing(machine.id) ? (
              <Text testID={id(`${machine.id}-status`)} class="ms-auto shrink-0 text-[12px] leading-[17px] text-muted-foreground">
                {status()}
              </Text>
            ) : null}
          </Item>
        );
      })}
    </View>
  );
}
