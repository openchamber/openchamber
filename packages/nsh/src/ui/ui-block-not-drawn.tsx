import { signal, Text, untracked, View } from "nsh";

import { localizedProblem } from "@/components/chat/uiBlocks/strayQuote";

import { t, translate } from "../lib/i18n";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { META } from "./ui-block-tones";

export function NotDrawn(props: { source: string; errors: string[]; partial?: boolean; unread?: string | null; testID?: string }) {
  const open = signal(false);
  return () => {
    const unread = props.unread ?? null;
    const shown = unread === null ? [...new Set(props.errors.map((error) => localizedProblem(error, translate)))] : [];
    return (
      <View testID={props.testID} class={cx("gap-1", META)}>
        <Text class={props.partial || unread !== null ? "text-muted-foreground" : "text-status-error"}>{unread ?? t(props.partial ? "chat.uiBlock.partial" : "chat.uiBlock.invalid")}</Text>
        {shown.map((error) => (
          <Text class="text-muted-foreground">{error}</Text>
        ))}
        <View
          testID={props.testID ? `${props.testID}-source` : undefined}
          role="button"
          accessibilityState={{ expanded: open() }}
          onPress={() => open.set(!untracked(open))}
          class="w-fit self-start flex-row items-center gap-1 text-muted-foreground hover:text-foreground"
        >
          <Icon name="arrow-right-s" class={cx("size-4 shrink-0", open() && "rotate-90 rtl:-rotate-90")} />
          <Text>{t("chat.uiBlock.source")}</Text>
        </View>
        {open() ? (
          <Text class="font-mono" style={{ direction: "ltr" }}>
            {props.source}
          </Text>
        ) : null}
      </View>
    );
  };
}
