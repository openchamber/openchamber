import { host, platform, signal, Text, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { DropdownMenu, DropdownMenuItem } from "../../src/ui/dropdown-menu/dropdown-menu";
import { SessionMachineMoveItems } from "../../src/ui/session-machine-move-items";
import type { SessionMachineMoveItemsProps } from "../../src/ui/session-machine-move-items";
import {
  machineMoveEmptyStates, machineMoveFixtureControl, machineMoveFixtureID, machineMoveFixtureMarks,
  machineMoveFixtureViewport, sessionMachineMoveItemsStates,
} from "../../src/ui/session-machine-move-items.states";
import { probe } from "../probe";

type Request = Parameters<NonNullable<SessionMachineMoveItemsProps["openMachineWorkDialog"]>>[0];

export function SessionMachineMoveItemsFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  const empty = signal(false);
  const request = signal<Request | null>(null);
  const id = (part: string) => `${machineMoveFixtureID}-${part}`;
  return (
    <View
      testID="fixture"
      class="self-start items-start bg-background p-4 text-foreground antialiased"
      style={machineMoveFixtureViewport}
    >
      <View testID={id("clear-machines")} role="button" class={machineMoveFixtureControl} onPress={() => empty.set(true)}>
        <Text>{t("machineWork.picker.none")}</Text>
      </View>
      <View
        testID={id(locale() === "ar" ? "translated" : "translate")}
        role="button"
        class={machineMoveFixtureControl}
        onPress={() => void showLocale("ar")}
      >
        <Text>{t("common.language.arabic")}</Text>
      </View>
      <DropdownMenu
        defaultOpen
        contentClass="w-[328px]"
        trigger={
          <View testID={id("trigger")} class={machineMoveFixtureControl}>
            <Text>{t("sessions.sidebar.session.menu.moveTo")}</Text>
          </View>
        }
      >
        {(empty() ? machineMoveEmptyStates : sessionMachineMoveItemsStates).map((state) => (
          <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
            <SessionMachineMoveItems
              {...state.props}
              Item={DropdownMenuItem}
              testID={state.id}
              machines={empty() ? undefined : machineMoveFixtureMarks}
              openMachineWorkDialog={(next) => {
                probe(next.kind)();
                probe(JSON.stringify(next))();
                request.set(next);
              }}
            />
          </View>
        ))}
      </DropdownMenu>
      {(() => {
        const next = request();
        return next ? (
          <View testID={id(next.kind)} class={machineMoveFixtureControl}>
            <Text>{next.kind === "move-session" ? t("machineWork.move.title") : t("machineWork.send.title", { project: next.label })}</Text>
          </View>
        ) : null;
      })()}
    </View>
  );
}
