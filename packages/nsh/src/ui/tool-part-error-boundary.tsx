import { cleanup, effect, ErrorBoundary, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import { getToolIcon } from "./tool-presentation";
import { toolRowText } from "./tool-row-text";
import { rowTooltip } from "./row-tooltip";

export const toolPartErrorRowClass = "min-w-0 flex-row items-center gap-1.5 ps-px pe-2 py-1.5 sm:py-1 rounded-xl";

type Props = {
  children?: JSX.Element;
  displayName: string;
  errorLabel: string;
  resetKey: unknown;
  toolName: string;
  onFailureChange?: (failed: boolean) => void;
  renderFallback?: (content: JSX.Element) => JSX.Element;
  testID?: string;
};

export function ToolPartErrorBoundary(props: Props) {
  const failed = signal(false);
  let reported = false;
  effect(() => {
    const next = failed();
    if (next === reported) return;
    reported = next;
    untracked(() => props.onFailureChange?.(next));
  });

  let previousKey = props.resetKey;
  let retry: (() => void) | undefined;
  effect(() => {
    const key = props.resetKey;
    if (key === previousKey) return;
    previousKey = key;
    if (!retry) return;
    untracked(retry);
  });

  const partID = (part: string) => props.testID && `${props.testID}-${part}`;
  const fallback = (message: string | undefined, reset: () => void) => {
    retry = reset;
    failed.set(true);
    cleanup(() => {
      retry = undefined;
      failed.set(false);
    });
    const content = (
      <>
        <View class="size-3.5 shrink-0 text-status-error">{getToolIcon(props.toolName, null, undefined, partID("icon"))}</View>
        <View testID={partID("title")} class="shrink-0">
          <Text class={`${toolRowText()} text-status-error`}>{props.displayName}</Text>
        </View>
        {message ? (
          <View testID={partID("description")} tooltip={rowTooltip(message)} class="min-w-0 shrink truncate">
            <Text class={`truncate ${toolRowText()} text-tools-description`}>{`${props.errorLabel}: ${message}`}</Text>
          </View>
        ) : null}
      </>
    );
    return props.renderFallback
      ? props.renderFallback(content)
      : <View testID={props.testID} class={toolPartErrorRowClass}>{content}</View>;
  };
  return <ErrorBoundary fallback={(error, reset) => fallback(error instanceof Error ? error.message : undefined, reset)}>{() => props.children}</ErrorBoundary>;
}
