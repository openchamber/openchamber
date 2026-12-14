import { host, platform, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { SessionReadMenuItem, SessionReadShortcut } from "../../src/ui/session-read-menu-item";
import type { SessionReadMenuItemProps } from "../../src/ui/session-read-menu-item";
import { sessionReadMenuItemStates, sessionReadShortcutStates } from "../../src/ui/session-read-menu-item.states";
import { probe } from "../probe";

type State = (typeof sessionReadMenuItemStates)[number];

function SessionReadRow(state: State) {
  const unread = signal(state.session === "unread");
  const enabled = state.session === "read" || state.session === "unread";
  const Item: SessionReadMenuItemProps["Item"] = (props) => (
    <View
      testID={props.testID}
      role="menuitem"
      accessibilityLabel={props.accessibilityLabel}
      accessibilityState={{ disabled: state.disabled === true }}
      disabled={state.disabled}
      onPress={props.onSelect}
      class={`w-full flex-row items-center gap-2 rounded-[9px] px-2 py-1 text-[13.5px] leading-[20px] disabled:opacity-50 ${state.disabled ? "" : "hover:bg-interactive-hover focus-visible:bg-interactive-hover"} ${props.class ?? ""}`}
    >
      {props.children}
    </View>
  );
  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
      <SessionReadMenuItem
        testID={state.id}
        sessionId={state.id}
        Item={Item}
        available={state.session === "missing" ? undefined : enabled}
        unread={unread()}
        showShortcut={state.showShortcut}
        iconClassName={state.iconClassName}
        className={state.className}
        toggleSessionRead={(sessionId, wasUnread) => {
          probe(`toggle:${sessionId}:${wasUnread}`)();
          unread.set(!wasUnread);
        }}
      />
    </View>
  );
}

export function SessionReadMenuItemFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const ready = signal(false);
  void showLocale(host.params.locale === "en" ? "en" : "ar").then(ready.set);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {ready() ? sessionReadMenuItemStates.map((state) => <SessionReadRow {...state} />) : null}
      {ready() ? sessionReadShortcutStates.map(({ id, width, direction }) => (
        <View testID={id} class="flex-row" style={{ width, direction }}>
          <SessionReadShortcut />
        </View>
      )) : null}
    </View>
  );
}
