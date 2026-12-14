import { effect, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import type { ComposerReference } from "@/components/chat/composer/composerReferences";
import { receivedStatusLook } from "@/components/chat/sharePages/received/status";
import type { ReceivedPage } from "@/lib/received-pages/api";

import { BusyDots } from "./busy-dots";
import { Button } from "./button";
import { Icon } from "./icon";
import { icons } from "./icons";
import type { IconName } from "./icons";
import { PinPrompt } from "./pin-prompt";
import { t, template } from "../lib/i18n";

export type SharedPageReference = Extract<ComposerReference, { kind: "shared-page" }>;

export type SharedPageChipReceived = {
  page: ReceivedPage | null;
  turnedOff: boolean;
  checked: boolean;
  registerError: string | null;
  relayError: string | null;
  text: { agentText: string; outline: readonly string[] } | null;
};

export type SharedPageChipProps = {
  reference: SharedPageReference;
  onChange: (next: SharedPageReference) => void;
  received?: SharedPageChipReceived;
  onRetry?: () => Promise<void>;
  onPage?: (page: ReceivedPage) => void;
  onFailure?: (error: Error) => void;
  testID?: string;
};

const LOADING: SharedPageChipReceived = { page: null, turnedOff: false, checked: false, registerError: null, relayError: null, text: null };

const lookColorClass = (color: string | undefined) => {
  switch (color) {
    case "var(--status-success)":
      return "text-status-success";
    case "var(--status-error)":
      return "text-status-error";
    case "var(--status-warning)":
      return "text-status-warning";
    default:
      return "text-muted-foreground";
  }
};

const isIconName = (name: string): name is IconName => Object.hasOwn(icons, name);

export function SharedPageChip(props: SharedPageChipProps) {
  const busy = signal(false);
  const partID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const received = () => props.received ?? LOADING;

  effect(() => {
    const { page, text } = received();
    if (!page?.opened || !text) return;
    const title = page.title;
    const agentText = text.agentText;
    untracked(() => {
      const current = props.reference;
      if (current.opened && current.contextText === agentText && current.title === title) return;
      props.onChange({ ...current, opened: true, title, contextText: agentText });
    });
  });

  const retry = () => {
    if (!props.reference.receivedId || !props.onRetry) return;
    busy.set(true);
    void props.onRetry().finally(() => busy.set(false));
  };

  const detail = (): JSX.Element | null => {
    const state = received();
    const page = state.page;
    const look = page ? receivedStatusLook(page) : null;
    const needsPin = page && !page.opened && page.status === "open" && !state.relayError;
    if (state.turnedOff) {
      return <Text testID={partID("turned-off")} class="text-muted-foreground">{template("chat.sharedPage.turnedOff")}</Text>;
    }
    if (state.registerError) {
      return (
        <Text testID={partID("failed")} class="min-w-0 truncate text-status-error" tooltip={<Text>{state.registerError}</Text>}>
          {template("chat.sharedPage.chip.failed")}
        </Text>
      );
    }
    if (!page || (!state.checked && !page.opened && !state.relayError)) {
      return (
        <View testID={partID("loading")} class="flex-row items-baseline">
          <Text class="text-muted-foreground">{template("chat.sharedPage.chip.loading")}</Text>
          <BusyDots />
        </View>
      );
    }
    if (state.relayError) {
      return (
        <View testID={partID("relay-error")} class="min-w-0 flex-row items-center gap-1.5">
          <Text class="min-w-0 truncate text-status-error" tooltip={<Text>{state.relayError}</Text>}>{template("chat.sharedPage.chip.relayError")}</Text>
          <Button testID={partID("retry")} size="xs" variant="ghost" disabled={busy()} onPress={retry} label={template("chat.sharedPage.retry")} />
        </View>
      );
    }
    if (needsPin && props.reference.receivedId) {
      return <PinPrompt receivedId={props.reference.receivedId} onPage={(next: ReceivedPage) => props.onPage?.(next)} onFailure={(error: Error) => props.onFailure?.(error)} />;
    }
    if (!look) return null;
    const outline = state.text?.outline ?? [];
    return (
      <View testID={partID("status")} class="min-w-0 flex-col gap-0.5">
        <View class={`min-w-0 flex-row items-center gap-1 ${lookColorClass(look.color)}`}>
          <Icon name={isIconName(look.icon) ? look.icon : "error-warning"} class="size-3.5 shrink-0" />
          <Text class="min-w-0 truncate">{template(look.key)}</Text>
        </View>
        {outline.length > 0 ? (
          <View testID={partID("outline")} class="min-w-0 flex-col">
            {outline.slice(0, 3).map((line) => (
              <View class="min-w-0 flex-row gap-1.5">
                <Text accessibilityElementsHidden class="text-muted-foreground">•</Text>
                <Text class="min-w-0 truncate text-start text-foreground">{line}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>
    );
  };

  return () => {
    const page = received().page;
    const title = page?.opened && page.title ? page.title : t("chat.sharedPage.chip.label", { host: props.reference.host });
    const shown = detail();
    return (
      <View
        testID={props.testID}
        class="min-w-0 max-w-[28rem] self-start flex-col gap-1 rounded-[8px] border border-edge bg-background px-2 py-1.5 text-[12px] leading-[16px]"
      >
        <View class="min-w-0 flex-row items-center gap-1.5">
          <Icon name="pages" class="size-3.5 shrink-0 text-muted-foreground" />
          <Text testID={partID("title")} class="min-w-0 flex-1 truncate text-foreground" tooltip={<Text>{title}</Text>}>{title}</Text>
        </View>
        {shown ? <View class="min-w-0 flex-row items-center">{shown}</View> : null}
      </View>
    );
  };
}
