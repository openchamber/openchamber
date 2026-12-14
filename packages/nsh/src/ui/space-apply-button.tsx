import { computed, effect, keymap, signal, Text, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { locale, t } from "../lib/i18n";
import { Button } from "./button";
import { Icon } from "./icon";
import { Tooltip } from "./tooltip";

export type SpaceApplyButtonProps = {
  directory: string | null | undefined;
  spaceId?: string | null;
  isSpaceApplicable?: boolean;
  busy?: boolean;
  isVSCodeRuntime?: boolean;
  openApplyDialog?: (spaceId: string) => void;
  compact?: boolean;
  testID?: string;
};

function ApplyControl(props: SpaceApplyButtonProps) {
  const label = computed(() => {
    locale();
    return t("spaces.gitPanel.apply");
  });
  const hint = computed(() => {
    locale();
    return t("contextTooltips.git.spaceApply");
  });
  const hintVisible = signal(false);
  const dismissed = signal(false);
  effect(() => {
    if (hintVisible() && !dismissed()) {
      return keymap.bind("escape", () => dismissed.set(true), { when: "always" });
    }
  });

  return (
    <View class="flex-row shrink-0" onMouseLeave={() => dismissed.set(false)} onFocusOut={() => dismissed.set(false)}>
      <Tooltip
        testID={props.testID ? `${props.testID}-tooltip` : undefined}
        content={<Text>{hint()}</Text>}
        side="bottom"
        sideOffset={6}
        triggerClass="flex-row shrink-0"
        open={dismissed() ? false : undefined}
        onOpenChange={(open) => hintVisible.set(open)}
      >
        <Button
          testID={props.testID}
          variant="outline"
          size="sm"
          class="px-2 antialiased focus-visible:bg-btn-outline-bg-hover"
          accessibilityLabel={label()}
          disabled={props.busy}
          onPress={() => {
            if (!props.busy && props.spaceId) props.openApplyDialog?.(props.spaceId);
          }}
        >
          <Icon name="git-merge" class="size-3.5" />
          {props.compact ? null : <Text>{label()}</Text>}
        </Button>
      </Tooltip>
    </View>
  );
}

export function SpaceApplyButton(props: SpaceApplyButtonProps) {
  const enabled = computed(() => useUIStore((state) => state.isolatedSpacesEnabled));
  return () => enabled() && props.directory && props.spaceId && props.isSpaceApplicable && !props.isVSCodeRuntime
    ? <ApplyControl {...props} />
    : null;
}
