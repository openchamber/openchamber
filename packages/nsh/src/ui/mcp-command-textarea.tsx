import { effect, Image, Scroll, signal, Text, View } from "nsh";

import { parseShellCommand } from "@/components/sections/mcp/parseShellCommand";

import { t } from "../lib/i18n";
import marker from "./mcp-command-textarea-marker.svg";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Textarea } from "./textarea";
import { scaled, textLine } from "./root-size";

export type CommandTextareaProps = {
  value: string[];
  onChange: (v: string[]) => void;
  preview: (count: number) => string;
  onDetectUrl?: (url: string) => void;
  onCommit?: () => void;
  previewOpen?: boolean;
  onPreviewOpenChange?: (open: boolean) => void;
  testID?: string;
};

const EXAMPLE = "npx\n-y\n@modelcontextprotocol/server-postgres\npostgresql://user:pass@host/db";
const FIELD_LINE_HEIGHT = 18;
const PREVIEW_LINE_HEIGHT = 17;

const partID = (id: string | undefined, part: string) => id ? `${id}-${part}` : undefined;

function CommandPreview(props: CommandTextareaProps) {
  const ownOpen = signal(false);
  const open = () => props.previewOpen ?? ownOpen();
  const label = () => props.preview(props.value.length);
  const viewportHeight = () =>
    scaled(16) + textLine(PREVIEW_LINE_HEIGHT) * props.value.reduce((count, arg) => count + arg.split("\n").length, 0);

  return (
    <View class="gap-1">
      <View
        testID={partID(props.testID, "preview")}
        role="button"
        accessibilityLabel={label()}
        accessibilityState={{ expanded: open() }}
        onPress={() => {
          const next = !open();
          if (props.previewOpen === undefined) ownOpen.set(next);
          props.onPreviewOpenChange?.(next);
        }}
        class="group flex-row items-start gap-1 cursor-pointer select-none text-muted-foreground hover:text-foreground focus-visible:bg-interactive-hover"
      >
        <Image
          src={marker}
          accessibilityElementsHidden
          class={`mt-1 size-[0.5625rem] shrink-0 tint-current ${open() ? "rotate-90" : "rtl:rotate-180"}`}
        />
        <Text class="min-w-0 shrink text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">{label()}</Text>
      </View>
      {open() ? (
        <ScrollableOverlay
          frameTestID={partID(props.testID, "arguments")}
          outerClass="rounded-md bg-surface-elevated pr-0"
          fillContainer={false}
        >
          <Scroll
            horizontal
            class="w-full"
            style={{ height: viewportHeight() }}
            contentClass="min-w-full flex-col px-3 py-2"
          >
            {props.value.map((arg, index) => (
              <View
                testID={partID(props.testID, `arg-${index}`)}
                class="flex-row items-start gap-2 font-mono text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]"
              >
                <Text
                  testID={partID(props.testID, `arg-${index}-index`)}
                  class="mt-[0.09375rem] h-[0.875rem] shrink-0 select-none text-muted-foreground"
                >
                  {`[${index}]`}
                </Text>
                <Text class="shrink-0 select-text whitespace-pre text-foreground/80">{arg}</Text>
              </View>
            ))}
          </Scroll>
        </ScrollableOverlay>
      ) : null}
    </View>
  );
}

export function CommandTextarea(props: CommandTextareaProps) {
  let previous = props.value;
  const text = signal(previous.join("\n"));
  const resizedHeight = signal<number | null>(null);
  const minFieldHeight = () => resizedHeight() === null
    ? scaled(10) + Math.max(4, props.value.length + 1) * textLine(FIELD_LINE_HEIGHT)
    : 80;

  effect(() => {
    const value = props.value;
    if (previous.length === value.length && previous.every((arg, index) => arg === value[index])) return;
    previous = value;
    text.set(value.join("\n"));
  });

  let becameLink = false;
  const commit = (raw: string) => {
    text.set(raw);
    const lines = raw.split("\n").filter((line) => line.trim().length > 0);
    const candidate = lines.length === 1 ? lines[0].trim() : "";
    if (props.onDetectUrl && /^https?:\/\/\S+$/i.test(candidate)) {
      becameLink = true;
      props.onDetectUrl(candidate);
    } else props.onChange(lines);
  };

  let pastedCommand: string | null = null;
  const change = (raw: string) => {
    const replacedByPaste = raw === pastedCommand;
    pastedCommand = null;
    if (!replacedByPaste) {
      commit(raw);
      return;
    }
    const lines = parseShellCommand(raw.trim());
    text.set(lines.join("\n"));
    props.onChange(lines);
  };

  return (
    <View testID={props.testID} class="gap-2">
      <Textarea
        testID={partID(props.testID, "input")}
        value={text()}
        onChange={change}
        onPaste={({ text: pasted }) => {
          const command = pasted.trim();
          pastedCommand = !command.includes("\n") && /\s/.test(command) ? pasted : null;
        }}
        onBlur={() => {
          if (becameLink) return;
          commit(text().split("\n").map((line) => line.trimEnd()).join("\n"));
          props.onCommit?.();
        }}
        placeholder={EXAMPLE}
        accessibilityLabel={EXAMPLE}
        resizeLabel={t("textarea.resizeHandleAria")}
        class={`font-mono text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] min-h-[${minFieldHeight()}px]`}
        resizedHeight={resizedHeight()}
        onResizeHeightChange={resizedHeight.set}
      />
      <If when={props.value.length > 0}><CommandPreview {...props} /></If>
    </View>
  );
}
