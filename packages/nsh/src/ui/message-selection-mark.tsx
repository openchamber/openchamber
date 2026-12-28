import { computed, View } from "nsh";

import { t } from "../lib/i18n";
import { Checkbox } from "./checkbox";

export type MessageSelectionMarkProps = {
  sessionId: string | null | undefined;
  unitKey: string | null;
  kind: "prompt" | "answer";
  showCheckbox?: boolean;
  selected?: boolean | null;
  onToggle?: (sessionId: string, unitKey: string) => void;
  testID?: string;
};

export function MessageSelectionMark(props: MessageSelectionMarkProps) {
  const visible = computed(() => props.showCheckbox !== false && props.selected != null && Boolean(props.sessionId && props.unitKey));
  return () => visible() ? (
    <View
      testID={props.testID}
      class={`absolute -start-9 z-10 size-5 items-center justify-center ${props.kind === "prompt" ? "top-[0.9375rem]" : "top-[0.1875rem]"}`}
    >
      <Checkbox
        testID={props.testID && `${props.testID}-checkbox`}
        checked={props.selected === true}
        onChange={() => {
          const { sessionId, unitKey } = props;
          if (visible() && sessionId && unitKey) props.onToggle?.(sessionId, unitKey);
        }}
        ariaLabel={t(props.kind === "prompt" ? "chat.messageSelection.selectPrompt" : "chat.messageSelection.selectAnswer")}
        class="size-4 min-h-4 min-w-4 focus-visible:bg-interactive-hover focus-visible:ring-transparent focus-visible:ring-offset-0"
        iconClass="scale-[1.2]"
      />
    </View>
  ) : null;
}
