import { computed, effect, keymap, platform, signal, Text, View, inputModality } from "nsh";
import type { JSX } from "nsh";

import { t } from "../lib/i18n";
import { TooltipLabelWithShortcut } from "./action-toolbar/action-toolbar";
import { Button } from "./button";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { Tooltip } from "./tooltip";

export type ContextZoneWindowButtonsProps = {
  expandable: boolean;
  expanded: boolean;
  onToggleExpanded: () => void;
  onDetach?: () => void;
  expandShortcut?: string;
  testID?: string;
};

const DEFAULT_EXPAND_SHORTCUT = platform.os === "macos" ? "⌘ + ⇧ + F" : "Ctrl + Shift + F";

function WindowButton(props: {
  id?: string;
  label: string;
  icon: IconName;
  onPress: () => void;
  hint: JSX.Element;
}) {
  const focused = signal(false);
  const dismissed = signal(false);
  const visible = signal(false);
  const dismiss = () => {
    focused.set(false);
    visible.set(false);
    dismissed.set(true);
  };

  effect(() => {
    if ((focused() || visible()) && !dismissed()) return keymap.bind({ escape: dismiss }, { when: "always" });
  });

  return (
    <View
      class="shrink-0"
      onFocusIn={() => {
        dismissed.set(false);
        focused.set(inputModality() !== "pointer");
      }}
      onFocusOut={() => {
        focused.set(false);
        dismissed.set(false);
      }}
      onMouseEnter={() => dismissed.set(false)}
      onMouseLeave={() => dismissed.set(false)}
    >
      <Tooltip
        side="bottom"
        sideOffset={6}
        testID={props.id ? `${props.id}-tooltip` : undefined}
        open={dismissed() ? false : focused() ? true : undefined}
        onOpenChange={visible.set}
        content={props.hint}
      >
        <Button
          variant="ghost"
          size="sm"
          class="w-7 px-0 focus-visible:bg-btn-ghost-bg-hover"
          testID={props.id}
          accessibilityLabel={props.label}
          onPress={() => {
            dismiss();
            props.onPress();
          }}
        >
          <Icon name={props.icon} testID={props.id ? `${props.id}-icon` : undefined} />
        </Button>
      </Tooltip>
    </View>
  );
}

export function ContextZoneWindowButtons(props: ContextZoneWindowButtonsProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const detachable = computed(() => props.onDetach !== undefined);
  const expandable = computed(() => props.expandable);
  const detachLabel = () => t("contextPanel.window.open");
  const expandLabel = () => t(props.expanded ? "contextPanel.actions.collapsePanel" : "contextPanel.actions.expandPanel");
  return (
    <>
      {detachable() ? (
        <WindowButton
          id={id("detach")}
          label={detachLabel()}
          icon="external-link"
          onPress={() => props.onDetach?.()}
          hint={<Text>{detachLabel()}</Text>}
        />
      ) : null}
      {expandable() ? (
        <WindowButton
          id={id("expand")}
          label={expandLabel()}
          icon={props.expanded ? "fullscreen-exit" : "fullscreen"}
          onPress={() => props.onToggleExpanded()}
          hint={<TooltipLabelWithShortcut label={expandLabel()} shortcut={props.expandShortcut ?? DEFAULT_EXPAND_SHORTCUT} />}
        />
      ) : null}
    </>
  );
}
