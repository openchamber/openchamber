import { host, platform, signal, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { DropdownMenu, DropdownMenuItem } from "../../src/ui/dropdown-menu/dropdown-menu";
import { Button } from "../../src/ui/button";
import { SessionAiRenameMenuItem } from "../../src/ui/session-ai-rename-menu-item";
import { sessionAiRenameFixture as fixture, sessionAiRenameMenuItemStates as states } from "../../src/ui/session-ai-rename-menu-item.states";
import { probe } from "../probe";

export function SessionAiRenameMenuItemFixture() {
  const localized = signal(false);
  const open = signal(true);
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(fixture.locale).then(localized.set);
  return (
    <View testID="fixture" class="self-start w-[720px] h-[528px] items-start p-4 bg-background text-foreground antialiased">
      {localized() ? (
        <DropdownMenu
          open={open()}
          onOpenChange={open.set}
          trigger={<Button variant="ghost" size="sm" testID={fixture.trigger} label={t(fixture.triggerLabel)} />}
        >
          {states.map((state) => (
            <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
              <SessionAiRenameMenuItem
                sessionID={state.id}
                directory={state.directory}
                open={open()}
                Item={DropdownMenuItem}
                testID={state.id}
                aiRenameAction={state.name === "checking" ? undefined : {
                  pending: state.pending,
                  disabled: state.disabled,
                  hint: t(state.hint),
                  run: probe(`rename:${state.id}`),
                }}
              />
            </View>
          ))}
        </DropdownMenu>
      ) : null}
    </View>
  );
}
