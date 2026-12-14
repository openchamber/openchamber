import { cleanup, effect, inputModality, keymap, platform, signal, Text, View } from "nsh";

import type { useFileKinds } from "@/components/views/files/view/useFileKinds";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Icon } from "./icon";
import { TooltipContent } from "./tooltip";
import type { useFileCanvas } from "./use-file-canvas";

type NoticeKey =
  | "filesView.editor.unknownEncoding"
  | "filesView.excalidraw.installHint"
  | "filesView.excalidraw.installAction"
  | "contextTooltips.files.excalidrawSettings";

type NoticeProps = {
  fileCanvas: Pick<ReturnType<typeof useFileCanvas>, "openExcalidrawExtensionCard">;
  fileKinds?: Pick<ReturnType<typeof useFileKinds>, "hasUnknownEncoding" | "suggestExcalidrawExtension">;
  t?: (key: NoticeKey) => string;
  testID?: string;
};

const NOTICE_ROW = "flex-row shrink-0 items-center gap-2 border-b border-oc-edge-muted bg-surface-muted px-3 py-1.5 text-[16px] leading-[24px] text-muted-foreground antialiased";

function InstallAction(props: { label: string; hint: string; onPress: () => void; testID?: string }) {
  const open = signal(false);
  const touch = platform.idiom === "phone" || platform.idiom === "pad";
  let touchTimer: number | undefined;
  let holding = false;

  const clearTouchTimer = () => {
    if (touchTimer !== undefined) clearTimeout(touchTimer);
    touchTimer = undefined;
  };
  const dismiss = () => {
    clearTouchTimer();
    open.set(false);
  };
  const activate = () => {
    dismiss();
    props.onPress();
  };
  cleanup(clearTouchTimer);
  effect(() => {
    if (open()) return keymap.bind("escape", dismiss, { when: "always" });
  });

  return (
    <View
      testID={touch ? props.testID : undefined}
      class="group shrink-0"
      role={touch ? "button" : undefined}
      accessibilityLabel={touch ? props.label : undefined}
      onPress={touch ? activate : undefined}
      onFocusIn={() => {
        if (inputModality() !== "pointer") open.set(true);
      }}
      onFocusOut={dismiss}
      delayLongPress={600}
      onLongPress={touch ? () => {
        clearTouchTimer();
        holding = true;
        open.set(true);
      } : undefined}
      onPressUp={touch ? () => {
        if (!holding) return;
        holding = false;
        touchTimer = setTimeout(dismiss, 1600);
      } : undefined}
      tooltip={
        <TooltipContent
          testID={props.testID ? `${props.testID}-tooltip` : undefined}
          side="bottom"
          sideOffset={6}
          open={open()}
          onOpenChange={(shown) => {
            if (shown) open.set(true);
            else dismiss();
          }}
        >
          <Text>{props.hint}</Text>
        </TooltipContent>
      }
    >
      <View accessibilityElementsHidden={touch}>
        <Button
          testID={touch ? undefined : props.testID}
          variant="outline"
          size="xs"
          class={touch ? "group-focus-visible:bg-btn-outline-bg-hover group-active:bg-btn-outline-bg-active" : "focus-visible:bg-btn-outline-bg-hover"}
          label={props.label}
          onPress={touch ? undefined : activate}
        />
      </View>
    </View>
  );
}

export function renderFileExtensionNotice(props: NoticeProps) {
  const unknown = props.fileKinds?.hasUnknownEncoding === true;
  const suggest = !unknown && props.fileKinds?.suggestExcalidrawExtension === true;
  if (!unknown && !suggest) return null;
  const translate = props.t ?? t;
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;

  return (
    <View testID={props.testID} class={NOTICE_ROW}>
      <View class="size-4 shrink-0" accessibilityElementsHidden>
        <Icon testID={part("icon")} name="information" />
      </View>
      <Text testID={part("text")} class={suggest ? "min-w-0 flex-1 truncate" : "min-w-0 flex-1"}>
        {translate(unknown ? "filesView.editor.unknownEncoding" : "filesView.excalidraw.installHint")}
      </Text>
      {suggest ? (
        <InstallAction
          testID={part("action")}
          label={translate("filesView.excalidraw.installAction")}
          hint={translate("contextTooltips.files.excalidrawSettings")}
          onPress={() => props.fileCanvas.openExcalidrawExtensionCard()}
        />
      ) : null}
    </View>
  );
}
