import { cleanup, Image, keymap, Text, View } from "nsh";

import { t } from "../lib/i18n";
import { icons } from "./icons";

export type CreateMachineWorktree = (root: string, kind: "quick" | "custom") => void;

export type WorktreeCreateActionsProps = {
  onQuick: () => void;
  onCustom?: () => void;
  className: string;
  machine?: string;
  testID?: string;
};

function WorktreeAction(props: {
  kind: "quick" | "custom";
  machine?: string;
  className: string;
  onPress: () => void;
  testID?: string;
}) {
  const label = () => props.kind === "quick"
    ? t("chat.chatInput.worktreeQuick")
    : t("chat.chatInput.worktreeCustom");
  const accessibleName = () => {
    const machine = props.machine;
    if (!machine) return label();
    return props.kind === "quick"
      ? t("chat.chatInput.machines.worktreeQuickOn", { machine })
      : t("chat.chatInput.machines.worktreeCustomOn", { machine });
  };
  let releaseEnter: (() => void) | undefined;
  const unbindEnter = () => {
    releaseEnter?.();
    releaseEnter = undefined;
  };
  cleanup(unbindEnter);
  const press = () => props.onPress();

  return (
    <View
      testID={props.testID}
      role="button"
      class={`flex-row ${props.className}`}
      accessibilityLabel={accessibleName()}
      onPress={press}
      onTouchStart={(event) => event.stopPropagation()}
      onFocus={() => {
        unbindEnter();
        const options = { forFocus: true, overFocused: true, repeat: true } as const;
        const unbind = keymap.bind("enter", press, options);
        const unbindShift = keymap.bind("shift+enter", press, options);
        releaseEnter = () => {
          unbind();
          unbindShift();
        };
      }}
      onBlur={unbindEnter}
    >
      <Image
        src={icons[props.kind === "quick" ? "flashlight" : "worktree"]}
        accessibilityElementsHidden
        class="tint-current size-4 shrink-0 text-muted-foreground"
      />
      <Text class="min-w-0 shrink">{label()}</Text>
    </View>
  );
}

export function WorktreeCreateActions(props: WorktreeCreateActionsProps) {
  return (
    <>
      <WorktreeAction
        kind="quick"
        machine={props.machine}
        className={props.className}
        onPress={props.onQuick}
        testID={props.testID && `${props.testID}-quick`}
      />
      {props.onCustom && (
        <WorktreeAction
          kind="custom"
          machine={props.machine}
          className={props.className}
          onPress={props.onCustom}
          testID={props.testID && `${props.testID}-custom`}
        />
      )}
    </>
  );
}
