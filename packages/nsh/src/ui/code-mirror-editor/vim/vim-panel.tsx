import { Text, View } from "nsh";

import type { VimStatus } from "./vim-session";

const TEXT_CLASS = "font-mono text-[12px] leading-[18px] text-muted-foreground";

export function VimPanel(props: { status: VimStatus; onLeaveMode: () => void }) {
  const line = () => {
    const { mode, prompt, message } = props.status;
    if (prompt) {
      return (
        <View class="min-w-0 flex-1 flex-row items-center">
          <Text testID="vim-prompt" class={TEXT_CLASS}>{`${prompt.prefix}${prompt.value.slice(0, prompt.caret)}`}</Text>
          <View class="h-[14px] w-px bg-foreground" />
          <Text class={`${TEXT_CLASS} min-w-0 flex-1`}>{prompt.value.slice(prompt.caret)}</Text>
          {prompt.desc ? <Text class={TEXT_CLASS}>{prompt.desc}</Text> : null}
        </View>
      );
    }
    if (message !== null) return <Text testID="vim-message" class={`${TEXT_CLASS} min-w-0 flex-1`} style={{ color: "red" }}>{message}</Text>;
    return (
      <View class="min-w-0 flex-1 flex-row">
        <View role="button" accessibilityLabel={mode} onPress={props.onLeaveMode}>
          <Text testID="vim-mode" class={TEXT_CLASS}>{mode}</Text>
        </View>
      </View>
    );
  };
  return (
    <View testID="vim-panel" class="min-h-[22px] w-full shrink-0 flex-row items-center border-t border-interactive-border bg-surface-elevated px-2 py-0.5">
      {line()}
      <Text testID="vim-pending" class={TEXT_CLASS}>{props.status.pending}</Text>
    </View>
  );
}
