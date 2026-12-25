import { Scroll, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { resolveSessionPlaceholder as reactPlaceholder } from "@/components/chat/column/sessionPlaceholder";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { DraftWelcome } from "./draft-welcome";
import type { DraftWelcomeProps } from "./draft-welcome";
import { HydrationSkeleton } from "./hydration-skeleton";
import { Icon } from "./icon";
import { SpaceChatPlaceholder } from "./space-chat-placeholder";
import type { SpaceChatPlaceholderProps } from "./space-chat-placeholder";

type ReactInput = Parameters<typeof reactPlaceholder>[0];

export type SessionPlaceholderInput = Omit<ReactInput, "t"> & {
  t?: ReactInput["t"];
  markReauthenticating?: () => void;
  draft?: Omit<DraftWelcomeProps, "exiting" | "testID">;
  space?: Omit<SpaceChatPlaceholderProps, "directory" | "testID">;
  testID?: string;
};

type ErrorTextKey =
  | "chat.container.sessionLoadError.title"
  | "chat.container.sessionLoadError.description"
  | "chat.container.sessionLoadError.authDescription"
  | "chat.container.sessionLoadError.retry"
  | "sessionAuth.expired.loginAction";

type Needs = Pick<SessionPlaceholderInput, "isSessionHydrating" | "loadStatus" | "messageCount" | "showsCachedRows" | "sessionIsWorking">;

const showsHydration = (input: Needs): boolean => Boolean(input.isSessionHydrating)
  && (input.messageCount === 0 || (input.loadStatus === "error" && !input.showsCachedRows && !input.sessionIsWorking));

export const needsSessionPlaceholder = (input: Needs): boolean => (
  showsHydration(input) || (input.messageCount === 0 && !input.sessionIsWorking)
);

export function resolveSessionPlaceholder(input: SessionPlaceholderInput): JSX.Element {
  const text = (key: ErrorTextKey) => input.t?.(key) ?? t(key);
  const part = (name: string) => input.testID ? `${input.testID}-${name}` : undefined;
  if (input.draftOpen || input.draftPresentationExiting) {
    if (!input.useCompactDraftLayout || input.isDesktopExpandedInput) return null;
    return <DraftWelcome {...input.draft} exiting={input.draftPresentationExiting} testID={part("draft")} />;
  }

  const failed = input.loadStatus === "error";
  const expanded = input.isDesktopExpandedInput;
  const holder = cx("relative min-h-0", expanded ? "pointer-events-none absolute inset-0 opacity-0" : "flex-1");
  if (showsHydration(input)) {
    if (input.spaceStopped && input.effectiveSessionDirectory) {
      return <SpaceChatPlaceholder {...input.space} directory={input.effectiveSessionDirectory} testID={part("space")} />;
    }
    if (failed) {
      return (
        <View testID={part("error")} class="min-h-0 flex-1 items-center justify-center px-6">
          <View class="max-w-sm items-center">
            <View testID={part("icon")} class="mb-3 size-9 items-center justify-center rounded-full bg-status-error/10 text-status-error">
              <Icon name="error-warning" class="size-4" />
            </View>
            <Text testID={part("title")} class="text-center text-[13.5px] leading-[20px] font-medium text-foreground">
              {text("chat.container.sessionLoadError.title")}
            </Text>
            <Text testID={part("description")} class="mt-1 text-center text-[12.5px] leading-[18px] text-muted-foreground">
              {text(input.authSessionExpired ? "chat.container.sessionLoadError.authDescription" : "chat.container.sessionLoadError.description")}
            </Text>
            <Button
              testID={part(input.authSessionExpired ? "login" : "retry")}
              variant="outline"
              size="sm"
              class="mt-4"
              label={text(input.authSessionExpired ? "sessionAuth.expired.loginAction" : "chat.container.sessionLoadError.retry")}
              onPress={input.authSessionExpired ? input.markReauthenticating : input.retrySessionLoad}
            />
          </View>
        </View>
      );
    }
    return (
      <View testID={part("hydration")} class={holder} accessibilityElementsHidden={expanded}>
        <Scroll class="absolute inset-0 min-w-px bg-background" scrollbar={false}>
          <View class="pt-6"><HydrationSkeleton waiting={!expanded} /></View>
        </Scroll>
      </View>
    );
  }

  if (needsSessionPlaceholder(input)) {
    return <View testID={part("empty")} class={holder} accessibilityElementsHidden={expanded} />;
  }

  return undefined;
}
