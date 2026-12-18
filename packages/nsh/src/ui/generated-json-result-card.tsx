import { cleanup, Clipboard, signal, Text, View, windowSize } from "nsh";

import type { GeneratedResult } from "@/components/chat/message/parts/generatedJsonResult";
import { changeRequestCopy } from "@/lib/source-control/changeRequestCopy";
import type { ChangeRequestTerm } from "@/lib/source-control/providers/descriptor";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Icon } from "./icon";
import { rowTooltip } from "./row-tooltip";
import { TOOLTIP_DELAY } from "./tooltip";

export type GeneratedJsonResultCardProps = {
  result: GeneratedResult;
  changeRequestTerm?: ChangeRequestTerm;
  copyTextToClipboard?: (text: string) => Promise<{ ok: boolean }>;
  testID?: string;
};

const requestTitleKeys = [
  "chat.generatedResult.pullRequest.title",
  "chat.generatedResult.mergeRequest.title",
  "chat.generatedResult.change.title",
] as const;

const labelClass = "text-[13.5px] leading-[20px] text-foreground";
const fieldClass = "text-[12px] leading-[17px] uppercase tracking-[0.12em] text-muted-foreground";

async function copyToNativeClipboard(text: string): Promise<{ ok: boolean }> {
  return { ok: await Clipboard.writeText(text) !== "failed" };
}

export function GeneratedJsonResultCard(props: GeneratedJsonResultCardProps) {
  const copied = signal(false);
  const tooltipOpen = signal(false);
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  let resetTimer: ReturnType<typeof setTimeout> | undefined;
  let hoverTimer: ReturnType<typeof setTimeout> | undefined;
  let mounted = true;
  let pointerDown = false;

  const closeTooltip = () => {
    clearTimeout(hoverTimer);
    tooltipOpen.set(false);
  };
  cleanup(() => {
    mounted = false;
    clearTimeout(resetTimer);
    clearTimeout(hoverTimer);
  });

  const copyLabel = () => t(copied() ? "chat.generatedResult.actions.copied" : "chat.generatedResult.actions.copy");
  const title = () => {
    if (props.result.kind === "commit") return t("chat.generatedResult.commit.title");
    const key = changeRequestCopy(requestTitleKeys[0], props.changeRequestTerm ?? "pullRequest");
    return t(requestTitleKeys.find((titleKey) => titleKey === key) ?? requestTitleKeys[0]);
  };

  const handleCopy = async () => {
    const { result, copyTextToClipboard = copyToNativeClipboard } = props;
    const text = result.kind === "commit"
      ? [result.subject, ...result.highlights.map((highlight) => `- ${highlight}`)].join("\n")
      : [result.title, result.body].filter(Boolean).join("\n\n");
    try {
      const { ok } = await copyTextToClipboard(text || result.raw);
      if (!ok || !mounted) return;
    } catch {
      return;
    }

    clearTimeout(resetTimer);
    copied.set(true);
    resetTimer = setTimeout(() => copied.set(false), 2000);
  };

  const body = () => {
    const result = props.result;
    if (result.kind === "commit") {
      return (
        <>
          <Text testID={id("subject")} class={labelClass}>{result.subject}</Text>
          {result.highlights.length > 0 ? (
            <View role="list" class="gap-1">
              {result.highlights.map((highlight, index) => (
                <View testID={id(`highlight-${index}`)} class="flex-row gap-2 text-sm text-muted-foreground">
                  <Text testID={id(`highlight-${index}-marker`)} class="shrink-0">-</Text>
                  <Text testID={id(`highlight-${index}-text`)} class="min-w-0 shrink">{highlight}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </>
      );
    }

    return (
      <>
        {result.title ? (
          <View testID={id("request-title")} class="gap-1">
            <Text testID={id("title-label")} class={fieldClass}>{t("chat.generatedResult.pullRequest.titleLabel")}</Text>
            <Text testID={id("title-text")} class={labelClass}>{result.title}</Text>
          </View>
        ) : null}
        {result.body ? (
          <View testID={id("request-body")} class="gap-1">
            <Text testID={id("body-label")} class={fieldClass}>{t("chat.generatedResult.pullRequest.bodyLabel")}</Text>
            <Text testID={id("body-text")} class="whitespace-pre-wrap break-words font-sans text-sm leading-relaxed text-muted-foreground">{result.body}</Text>
          </View>
        ) : null}
      </>
    );
  };

  return (
    <View testID={props.testID} selectable class="group my-4 overflow-hidden rounded-2xl bg-oc-tile antialiased">
      <View class="flex-row items-center justify-between border-b border-oc-edge px-3 py-1.5">
        <Text testID={id("heading")} class="min-w-0 shrink font-mono text-[13px] leading-[19.5px] text-muted-foreground">
          {title()}
        </Text>
        <View
          class="shrink-0"
          focusable={false}
          tooltip={rowTooltip(<Text>{copyLabel()}</Text>, { open: tooltipOpen(), testID: id("tooltip") })}
          onMouseEnter={(event) => {
            if (event.pointerType !== "mouse" || tooltipOpen()) return;
            clearTimeout(hoverTimer);
            hoverTimer = setTimeout(() => tooltipOpen.set(true), TOOLTIP_DELAY);
          }}
          onMouseLeave={() => {
            pointerDown = false;
            closeTooltip();
          }}
          onFocusIn={() => {
            if (pointerDown) return;
            clearTimeout(hoverTimer);
            tooltipOpen.set(true);
          }}
          onFocusOut={closeTooltip}
          onPressDown={(event) => {
            if (event.clickCount === 0) return;
            pointerDown = true;
            closeTooltip();
          }}
          onPressUp={() => { pointerDown = false; }}
          onKeyDown={(event) => {
            pointerDown = false;
            if (event.key === "Escape") closeTooltip();
          }}
        >
          <Button
            testID={id("copy")}
            variant="ghost"
            size="xs"
            onPress={() => { void handleCopy(); }}
            accessibilityLabel={copyLabel()}
            class={`w-[26px] px-1.5 text-muted-foreground hover:text-foreground transition duration-150 ease-out ${windowSize().width >= 768 ? "opacity-0 group-hover:opacity-100" : ""}`}
          >
            <Icon name={copied() ? "check" : "file-copy"} testID={id(copied() ? "copied" : "copy-icon")} accessibilityElementsHidden class="pointer-events-none size-3.5" />
          </Button>
        </View>
      </View>
      <View class="gap-3 px-3 py-3">{body()}</View>
    </View>
  );
}
