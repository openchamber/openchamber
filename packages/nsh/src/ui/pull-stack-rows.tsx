import { Image, Text, View } from "nsh";
import type { ImageAsset } from "nsh";

import type { IconName } from "@/components/icon/icons";
import { REFERENCE_META_TEXT } from "@/components/references/referencePickerItems";
import type { PullRequestStack, PullRequestStackLayer } from "@/lib/api/types";

import { t } from "../lib/i18n";
import { FOCUS_FILL } from "./focus";
import { icons } from "./icons";
import { rowTooltip } from "./row-tooltip";

type LayerLook = { icon: IconName; color: string };

export type PullStackRowsProps = {
  stack: PullRequestStack;
  current: number;
  numberLabel: (number: number) => string;
  currentLook: LayerLook;
  onOpen?: (layer: PullRequestStackLayer) => void;
  testID?: string;
};

const layerLook = (layer: PullRequestStackLayer): LayerLook => {
  if (layer.state === "merged") return { icon: "git-merge", color: "var(--pr-merged)" };
  if (layer.state === "closed") return { icon: "git-close-pull-request", color: "var(--pr-closed)" };
  if (layer.draft) return { icon: "git-pr-draft", color: "var(--pr-draft)" };
  return { icon: "git-pull-request", color: "var(--pr-open)" };
};

const glyphs: Partial<Record<IconName, ImageAsset>> = icons;
const colorToken = (color: string) => /^var\(--([\w-]+)\)$/.exec(color)?.[1];
const rowClass = "flex-row min-w-0 items-center gap-1.5";

export function PullStackRows(props: PullStackRowsProps) {
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  return (
    <View testID={props.testID} role="list" class="min-w-0 flex-col gap-1.5 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] antialiased">
      <Each of={[...props.stack.layers].reverse()} key={(layer) => layer.number}>
        {(layer) => {
          const current = () => layer().number === props.current;
          const actionable = () => !current() && Boolean(props.onOpen);
          const look = () => current() ? props.currentLook : layerLook(layer());
          const token = () => colorToken(look().color);
          const id = (suffix = "") => part(`${layer().number}${suffix}`);
          const label = () => props.numberLabel(layer().number);
          return (
            <View
              testID={id()}
              role={actionable() ? "button" : "group"}
              accessibilityLabel={`${label()} ${layer().title}`.trim()}
              accessibilityState={current() ? { current: true } : undefined}
              focusable={actionable()}
              tooltip={rowTooltip(layer().title)}
              onPress={actionable() ? () => props.onOpen?.(layer()) : undefined}
              class={actionable() ? `${rowClass} max-[1025px]:pointer-coarse:min-h-9 w-full rounded-[7px] text-start text-muted-foreground hover:text-foreground ${FOCUS_FILL}` : rowClass}
            >
              <Image
                testID={id("-icon")}
                accessibilityElementsHidden
                src={glyphs[look().icon] ?? icons["git-pull-request"]}
                class={`size-3.5 shrink-0 tint-current ${token() ? `text-${token()}` : ""}`}
                style={token() ? undefined : { tintColor: look().color }}
              />
              <Text testID={id("-number")} class={`shrink-0 whitespace-nowrap ${current() ? "text-foreground" : REFERENCE_META_TEXT}`}>
                {label()}
              </Text>
              <Text testID={id("-title")} class={`min-w-0 shrink truncate ${current() ? "font-medium text-foreground" : ""}`}>
                {layer().title}
              </Text>
            </View>
          );
        }}
      </Each>
      <View
        testID={part("trunk")}
        role="group"
        accessibilityLabel={props.stack.base}
        accessibilityDescription={t("stacks.preview.trunk")}
        focusable={false}
        class={`${rowClass} ${REFERENCE_META_TEXT}`}
        tooltip={rowTooltip(t("stacks.preview.trunk"))}
      >
        <Image testID={part("trunk-icon")} src={icons["git-branch"]} accessibilityElementsHidden class="size-3.5 shrink-0 tint-current" />
        <Text testID={part("trunk-branch")} class="min-w-0 shrink truncate font-mono">{props.stack.base}</Text>
      </View>
    </View>
  );
}
