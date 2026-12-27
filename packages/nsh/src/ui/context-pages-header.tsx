import { computed, Image, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { ContextPanelTab } from "@/stores/ui/types";
import { useUIStore } from "@/stores/useUIStore";

import { direction, getInlineStartSide, t } from "../lib/i18n";
import { Button } from "./button";
import { icons } from "./icons";
import { Icon } from "./icon";
import { rem } from "./root-size";
import { TooltipContent } from "./tooltip";

export type ContextPagesHeaderProps = {
  tab: ContextPanelTab | null;
  directoryKey: string | null;
  children: JSX.Element;
  testID?: string;
};

const WIDE_HEADER_REM = 24;

export function ContextPagesHeader(props: ContextPagesHeaderProps) {
  const width = signal(Infinity);
  const compact = () => width() < rem(WIDE_HEADER_REM);
  const onPages = computed(() => props.tab?.mode === "pages");
  const listLabel = () => t("contextPanel.mode.pages");
  const pageTitle = () => props.tab?.targetPath
    ? props.tab.label?.trim() || t("chat.sharedPage.untitled")
    : null;
  const title = () => pageTitle() ?? listLabel();
  const partID = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const backToPages = () => {
    if (props.directoryKey) {
      useUIStore.getState().openContextPanelTab(props.directoryKey, { mode: "pages" });
    }
  };

  return () => !onPages() ? props.children : (
    <View
      testID={props.testID}
      class="min-w-0 flex-1 flex-row items-stretch"
      onLayout={({ bounds }) => width.set(bounds.size.width)}
    >
      <View class={compact() ? "hidden" : "min-w-0 flex-1 flex-row items-stretch"}>
        {props.children}
      </View>
      {compact() ? (
        <View class="min-w-0 flex-1 flex-row items-center gap-1 ps-1.5">
          {pageTitle() !== null ? (
            <Button
              testID={partID("back")}
              variant="ghost"
              size="sm"
              class="size-7 p-0 pointer-coarse:size-9 focus-visible:bg-interactive-hover"
              accessibilityLabel={t("contextPanel.actions.backToPanel", { panel: listLabel() })}
              onPress={backToPages}
            >
              <Icon name="arrow-left" class="size-4 shrink-0" accessibilityElementsHidden />
            </Button>
          ) : (
            <Image
              src={icons.pages}
              testID={partID("list-icon")}
              accessibilityElementsHidden
              class="ms-1.5 size-4 shrink-0 text-muted-foreground tint-current"
            />
          )}
          <Text
            testID={partID("label")}
            class="min-w-0 shrink truncate text-[13.5px] leading-[20px] text-foreground"
            style={{
              writingDirection: pageTitle() === null ? undefined : "auto",
              textAlign: getInlineStartSide(direction()),
            }}
            tooltip={<TooltipContent testID={partID("full-title")}><Text>{title()}</Text></TooltipContent>}
          >
            {title()}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
