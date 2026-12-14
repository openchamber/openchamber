import { host, platform, signal, View } from "nsh";
import type { JSX } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { DropdownMenu, DropdownMenuItem } from "../../src/ui/dropdown-menu/dropdown-menu";
import { Toaster } from "../../src/ui/sonner";
import { fixtureLocale, takeOverWorktreeItemStates, triggerID, triggerKey } from "../../src/ui/take-over-worktree-item.states";
import { TakeOverWorktreeItem } from "../../src/ui/take-over-worktree-item";
import { probe } from "../probe";

export function TakeOverWorktreeItemFixture() {
  const ready = signal(false);
  void showLocale(fixtureLocale).then((loaded) => ready.set(loaded));
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start h-[360px] w-[400px] items-start bg-background p-4 text-foreground antialiased">
      {ready() ? (
        <DropdownMenu
          defaultOpen
          trigger={<Button testID={triggerID} size="sm" variant="ghost" label={t(triggerKey)} />}
        >
          {takeOverWorktreeItemStates.map(({ id, path, width, direction, iconClassName, count, sessions, disabled, failed }) => {
            function Item(props: { onClick?: () => void; className?: string; children?: JSX.Element }) {
              return (
                <DropdownMenuItem testID={id} onSelect={props.onClick} disabled={disabled} class={props.className}>
                  {props.children}
                </DropdownMenuItem>
              );
            }
            return (
              <View testID={`${id}-frame`} style={{ width, direction }}>
                <TakeOverWorktreeItem
                  path={path}
                  Item={Item}
                  operatorChildrenInWorktree={path ? sessions.slice(0, count) : undefined}
                  iconClassName={iconClassName}
                  takeOverSessions={async (children) => {
                    probe(`take-over:${id}:${children.map((child) => child.id).join(",")}`)();
                    return failed && children[0] ? [children[0].id] : [];
                  }}
                />
              </View>
            );
          })}
        </DropdownMenu>
      ) : null}
      <Toaster closeLabel={t("gitView.common.close")} />
    </View>
  );
}
