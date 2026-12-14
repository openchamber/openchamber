import { cleanup, Clipboard, effect, signal, View } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Icon } from "./icon";
import { rowTooltip } from "./row-tooltip";
import { toast } from "./toast";

export type CopyToolOutputResult = { ok: boolean };

export type CopyToolOutputButtonProps = {
  output: string | (() => string | null);
  copyTextToClipboard?: (text: string) => Promise<CopyToolOutputResult>;
  testID?: string;
};

const COPIED_MS = 1200;

const copyNatively = async (text: string): Promise<CopyToolOutputResult> => {
  try {
    return { ok: (await Clipboard.writeText(text)) !== "failed" };
  } catch {
    return { ok: false };
  }
};

export function CopyToolOutputButton(props: CopyToolOutputButtonProps) {
  const copied = signal(false);
  let timer: number | undefined;
  cleanup(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
  effect(() => {
    void props.output;
    copied.set(false);
  });
  const copy = async () => {
    const source = props.output;
    const output = typeof source === "function" ? source() : source;
    const result = output === null ? { ok: false } : await (props.copyTextToClipboard ?? copyNatively)(output);
    if (!result.ok) {
      toast.error(t("chat.toolPart.copyOutputFailed"));
      return;
    }
    copied.set(true);
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => copied.set(false), COPIED_MS);
  };
  return () => {
    const label = copied() ? t("chat.toolPart.copiedOutput") : t("chat.toolPart.copyOutput");
    return (
      <View class="shrink-0 self-start" tooltip={rowTooltip(label, { testID: props.testID ? `${props.testID}-tooltip` : undefined })}>
        <Button
          testID={props.testID}
          variant="ghost"
          size="icon"
          accessibilityLabel={label}
          class="h-6 w-6 rounded-md bg-surface-elevated/80 text-muted-foreground hover:text-foreground"
          onPress={() => void copy()}
        >
          <Icon testID={props.testID ? `${props.testID}-icon` : undefined} name={copied() ? "check" : "file-copy"} class="h-3.5 w-3.5" />
        </Button>
      </View>
    );
  };
}
