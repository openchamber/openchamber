import { effect, ErrorBoundary, Scroll, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Card, CardContent, CardHeader, CardTitle } from "./card";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";

export type ChatErrorBoundaryProps = {
  children: JSX.Element;
  sessionId?: string;
  defaultDetailsOpen?: boolean;
  testID?: string;
};

type ChatErrorBoundaryTexts = {
  title: string;
  description: string;
  sessionLabel: string;
  detailsSummary: string;
  resetAction: string;
  persistentHint: string;
};

export type ChatErrorBoundaryViewProps = ChatErrorBoundaryProps & {
  texts: ChatErrorBoundaryTexts;
};

function ErrorDetails(props: { label: string; error: unknown; defaultOpen?: boolean; testID?: string }) {
  const open = signal(props.defaultOpen ?? false);
  return (
    <View testID={props.testID} class="rounded-[4px] bg-muted p-3 font-mono text-[12px] leading-[16px]">
      <View
        testID={props.testID && `${props.testID}-summary`}
        role="button"
        accessibilityLabel={props.label}
        accessibilityState={{ expanded: open() }}
        onPress={() => open.set(!open())}
        class={`flex-row items-start cursor-pointer hover:bg-interactive-hover/80 ${FOCUS_FILL}`}
      >
        <View class="h-4 w-[12.7px] shrink-0 justify-center">
          <Icon name="play" class={open() ? "size-3 rotate-90" : "size-3 rtl:-scale-x-100"} />
        </View>
        <Text class="min-w-0 shrink">{props.label}</Text>
      </View>
      <If when={open()}>
        <Scroll testID={props.testID && `${props.testID}-trace`} class="mt-2 max-h-48">
          <Scroll horizontal>
            <View selectable class="whitespace-pre">
              <Text>{String(props.error)}</Text>
            </View>
          </Scroll>
        </Scroll>
      </If>
    </View>
  );
}

function ChatErrorFallback(props: Omit<ChatErrorBoundaryViewProps, "children"> & { error: unknown; reset: () => void }) {
  const failedSession = untracked(() => props.sessionId);
  if (process.env.NODE_ENV === "development") {
    console.error("Chat error caught by boundary:", props.error);
  }
  effect(() => {
    if (props.sessionId !== failedSession) untracked(props.reset);
  });

  const id = (part: string) => props.testID && `${props.testID}-${part}`;
  return (
    <View class="min-h-screen w-full items-center justify-center p-4 antialiased">
      <Card testID={props.testID} class="w-full max-w-md">
        <CardHeader>
          <CardTitle testID={id("title")} class="flex-row items-center justify-center gap-2 text-destructive">
            <Icon name="chat-3" class="size-5" />
            <Text class="min-w-0 shrink text-center">{props.texts.title}</Text>
          </CardTitle>
        </CardHeader>
        <CardContent class="gap-4">
          <Text testID={id("description")} class="text-center text-[14px] leading-[20px] text-muted-foreground">
            {props.texts.description}
          </Text>
          <If when={props.sessionId}>
            {(sessionId) => (
              <Text testID={id("session")} class="text-center text-[12px] leading-[16px] text-muted-foreground">
                {`${props.texts.sessionLabel}: ${sessionId()}`}
              </Text>
            )}
          </If>
          {props.error ? (
            <ErrorDetails
              testID={id("details")}
              label={props.texts.detailsSummary}
              error={props.error}
              defaultOpen={props.defaultDetailsOpen}
            />
          ) : null}
          <View class="flex-row gap-2">
            <Button
              testID={id("reset")}
              variant="outline"
              class={`flex-1 px-2.5 ${FOCUS_FILL}`}
              accessibilityLabel={props.texts.resetAction}
              onPress={props.reset}
            >
              <Icon name="restart" class="me-2" />
              <Text>{props.texts.resetAction}</Text>
            </Button>
          </View>
          <Text testID={id("hint")} class="text-center text-[12px] leading-[16px] text-muted-foreground">
            {props.texts.persistentHint}
          </Text>
        </CardContent>
      </Card>
    </View>
  );
}

export function ChatErrorBoundaryView(props: ChatErrorBoundaryViewProps) {
  return (
    <ErrorBoundary fallback={(error, reset) => (
      <ChatErrorFallback
        error={error}
        reset={reset}
        sessionId={props.sessionId}
        texts={props.texts}
        testID={props.testID}
        defaultDetailsOpen={props.defaultDetailsOpen}
      />
    )}>
      {props.children}
    </ErrorBoundary>
  );
}

export function ChatErrorBoundary(props: ChatErrorBoundaryProps) {
  return (
    <ChatErrorBoundaryView
      sessionId={props.sessionId}
      testID={props.testID}
      defaultDetailsOpen={props.defaultDetailsOpen}
      texts={{
        title: t("chat.errorBoundary.title"),
        description: t("chat.errorBoundary.description"),
        sessionLabel: t("chat.errorBoundary.sessionLabel"),
        detailsSummary: t("chat.errorBoundary.detailsSummary"),
        resetAction: t("chat.errorBoundary.resetAction"),
        persistentHint: t("chat.errorBoundary.persistentHint"),
      }}
    >
      {props.children}
    </ChatErrorBoundaryView>
  );
}
