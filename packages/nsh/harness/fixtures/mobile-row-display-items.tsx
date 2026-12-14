import { host, platform, signal, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { DropdownMenu } from "../../src/ui/dropdown-menu/dropdown-menu";
import { MenuDisabledReason } from "../../src/ui/dropdown-menu/menu-availability";
import { Icon } from "../../src/ui/icon";
import { MobileRowDisplayItems } from "../../src/ui/mobile-row-display-items";
import {
  mobileRowDisplayItemsState,
  mobileRowDisplayItemsStates,
  rowDisplayMenuLabel,
} from "../../src/ui/mobile-row-display-items.states";
import { probe } from "../probe";

export function MobileRowDisplayItemsFixture() {
  const state = mobileRowDisplayItemsState(String(host.params.state ?? host.params.unit ?? ""));
  const { id } = state;
  const pinned = signal(state.props.pinnedInWork);
  const detailed = signal(state.props.detailedZoneRows);
  const branchNames = signal(state.props.worktreeNameByBranch);
  const subagents = signal(state.props.showSubagentSessions);
  useUIStore.setState({ sessionWorkEnabled: state.sessionWorkEnabled });
  if (locale() !== state.locale) void showLocale(state.locale);
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();

  const set = (row: string, update: (next: boolean) => void) => (next: boolean) => {
    probe(`${row}:${next}`)();
    update(next);
  };

  return (
    <View testID="fixture" class="self-start bg-background p-4 text-foreground antialiased">
      {locale() === state.locale ? (
        <View testID={`${id}-frame`} class="h-[212px] items-center" style={{ width: state.width, direction: state.direction }}>
          <DropdownMenu
            defaultOpen={state.open}
            align="center"
            contentClass={`w-[${state.width}px]`}
            trigger={
              <Button testID={`${id}-trigger`} variant="chip" size="sm" class="w-8 px-2" accessibilityLabel={t(rowDisplayMenuLabel)}>
                <Icon name="list-settings" class="size-4" />
              </Button>
            }
          >
            <MenuDisabledReason.Provider value={() => state.disabled ? t(rowDisplayMenuLabel) : null}>
              <MobileRowDisplayItems
                testID={id}
                pinnedInWork={pinned()}
                setPinnedInWork={set("pinned-in-work", pinned.set)}
                detailedZoneRows={detailed()}
                setDetailedZoneRows={set("detailed", detailed.set)}
                worktreeNameByBranch={branchNames()}
                setWorktreeNameByBranch={set("branch-names", branchNames.set)}
                showSubagentSessions={subagents()}
                setShowSubagentSessions={set("subagents", subagents.set)}
                saveDisplayPreferences={(patch) => probe(`save:${JSON.stringify(patch)}`)()}
              />
            </MenuDisabledReason.Provider>
          </DropdownMenu>
        </View>
      ) : null}
    </View>
  );
}

export const mobileRowDisplayItemsFixtures = mobileRowDisplayItemsStates.map(({ id }) =>
  [id, MobileRowDisplayItemsFixture] as const
);
