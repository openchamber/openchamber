import { Clipboard, cleanup, ErrorBoundary as BaseErrorBoundary, Scroll, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { Button } from "../button";
import { Icon } from "../icon";
import { Card, CardContent, CardHeader, CardTitle } from "./card";

export const errorBoundaryStrings = {
  unknownError: "Unknown error",
  title: "Something went wrong",
  description: "The application encountered an unexpected error. This has been logged for debugging.",
  detailsSummary: "Error details",
  tryAgain: "Try again",
  copied: "Copied",
  copy: "Copy",
};

export const COPIED_MS = 1500;

export type ErrorCopy = (payload: string) => boolean | void | Promise<boolean | void>;

export type ErrorFallbackIDs = Partial<
  Record<"card" | "header" | "title" | "content" | "description" | "details" | "summary" | "trace" | "actions" | "retry" | "copy", string>
>;

export type ErrorBoundaryProps = {
  children?: JSX.Element;
  fallback?: JSX.Element;
  onCopy?: ErrorCopy;
  defaultDetailsOpen?: boolean;
  testIDs?: ErrorFallbackIDs;
};

function errorText({ error }: Pick<FallbackProps, "error">) {
  return error === undefined || error === null ? errorBoundaryStrings.unknownError : String(error);
}

function errorPayload(props: Pick<FallbackProps, "error">) {
  const { error } = props;
  const stack = error instanceof Error && error.stack ? `\n\nStack:\n${error.stack}` : "";
  return `${errorText(props)}${stack}`;
}

async function copyToClipboard(payload: string) {
  return (await Clipboard.writeText(payload)) !== "failed";
}

type FallbackProps = {
  error: unknown;
  reset: () => void;
  onCopy?: ErrorCopy;
  defaultDetailsOpen?: boolean;
  testIDs?: ErrorFallbackIDs;
};

function Details(props: { error: unknown; defaultOpen?: boolean; testIDs?: ErrorFallbackIDs }) {
  const open = signal(props.defaultOpen === true);
  return (
    <View testID={props.testIDs?.details} class="rounded-[4px] bg-muted p-3 font-mono text-[12px] leading-[16px]">
      <View
        testID={props.testIDs?.summary}
        role="button"
        accessibilityLabel={errorBoundaryStrings.detailsSummary}
        accessibilityState={{ expanded: open() }}
        onPress={() => open.set(!open())}
        class="flex-row hover:bg-error-summary-hover"
      >
        <View class="w-[0.79375rem] h-4 justify-center">
          <Icon name="play" class={open() ? "size-3 rotate-90" : "size-3 rtl:-scale-x-100"} />
        </View>
        <Text>{errorBoundaryStrings.detailsSummary}</Text>
      </View>
      {open() ? (
        <Scroll testID={props.testIDs?.trace} class="mt-2 max-h-48" style={{ direction: "ltr" }}>
          <Scroll horizontal>
            <View class="whitespace-nowrap">
              <Text class="select-text">{errorText(props)}</Text>
            </View>
          </Scroll>
        </Scroll>
      ) : null}
    </View>
  );
}

export function ErrorFallback(props: FallbackProps) {
  const copied = signal(false);
  let timer: number | undefined;
  cleanup(() => clearTimeout(timer));
  console.error("Error caught by boundary:", props.error);
  const copy = async () => {
    const ok = await (props.onCopy ?? copyToClipboard)(errorPayload(props));
    if (ok === false) return;
    copied.set(true);
    clearTimeout(timer);
    timer = setTimeout(() => copied.set(false), COPIED_MS);
  };
  const ids = props.testIDs;
  return (
    <View class="min-h-screen w-full items-center justify-center p-4 antialiased">
      <Card testID={ids?.card} class="w-full max-w-md">
        <CardHeader testID={ids?.header}>
          <CardTitle testID={ids?.title} class="flex-row items-center justify-center gap-2 text-destructive">
            <Icon name="error-warning" class="size-5" />
            <Text>{errorBoundaryStrings.title}</Text>
          </CardTitle>
        </CardHeader>
        <CardContent testID={ids?.content} class="gap-4">
          <View testID={ids?.description} class="items-center text-muted-foreground">
            <Text class="text-center text-[14px] leading-[20px]">{errorBoundaryStrings.description}</Text>
          </View>
          <Details error={props.error} defaultOpen={props.defaultDetailsOpen} testIDs={ids} />
          <View testID={ids?.actions} class="flex-row gap-2">
            <Button testID={ids?.retry} variant="outline" class="flex-1 px-2.5" onPress={props.reset}>
              <Icon name="restart" class="me-2" />
              <Text>{errorBoundaryStrings.tryAgain}</Text>
            </Button>
            <Button
              testID={ids?.copy}
              variant="outline"
              class="flex-1"
              label={copied() ? errorBoundaryStrings.copied : errorBoundaryStrings.copy}
              onPress={() => void copy()}
            />
          </View>
        </CardContent>
      </Card>
    </View>
  );
}

export function ErrorBoundary(props: ErrorBoundaryProps) {
  return (
    <BaseErrorBoundary
      fallback={(error, reset) =>
        props.fallback ?? (
          <ErrorFallback error={error} reset={reset} onCopy={props.onCopy} defaultDetailsOpen={props.defaultDetailsOpen} testIDs={props.testIDs} />
        )
      }
    >
      {props.children}
    </BaseErrorBoundary>
  );
}
