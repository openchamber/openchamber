import { Image, platform, Text, View } from "nsh";

import { normalizePath } from "@/lib/pathNormalization";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { icons } from "./icons";
import { TooltipContent } from "./tooltip";

export type SessionTrustPausedRowProps = {
  directory: string;
  directoryName?: string;
  resumeFolder?: (directory: string) => Promise<void>;
  testID?: string;
};

const touch = platform.idiom === "phone" || platform.idiom === "pad";

export function SessionTrustPausedRow(props: SessionTrustPausedRowProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const name = () => {
    if (props.directoryName !== undefined) return props.directoryName;
    const path = normalizePath(props.directory);
    if (!path) return "/";
    return path.slice(path.lastIndexOf("/") + 1) || path;
  };

  return (
    <View
      testID={props.testID}
      role="group"
      class={`flex-row min-w-0 items-center gap-2 border-b border-oc-edge ps-3 pe-1.5 ${touch ? "h-10" : "h-8"}`}
    >
      <Image
        testID={id("icon")}
        src={icons.alert}
        accessibilityElementsHidden
        class="tint-current size-3.5 shrink-0 text-status-warning"
      />
      <Text
        testID={id("text")}
        class="min-w-0 flex-1 truncate text-start text-sm leading-5 text-muted-foreground"
        tooltip={props.directory ? (
          <TooltipContent delay={500}>
            <Text style={{ writingDirection: "ltr" }}>{props.directory}</Text>
          </TooltipContent>
        ) : undefined}
      >
        {t("chat.trustPaused.text", { name: name() })}
      </Text>
      <Button
        testID={id("action")}
        variant="ghost"
        size="sm"
        onPress={() => void props.resumeFolder?.(props.directory)}
        class={`shrink-0 text-primary/80 hover:bg-transparent hover:text-primary focus-visible:bg-interactive-hover ${touch ? "min-h-9 min-w-9 text-sm" : ""}`}
        label={t("chat.trustPaused.action")}
      />
    </View>
  );
}
