import { computed, Image, signal, Text, View } from "nsh";
import { Toast } from "nsh/base";

import { useConfigStore } from "@/stores/useConfigStore";

import { direction, locale, t } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { Edge, HairlineRing } from "./edge";
import { ScrollableOverlay } from "./scrollable-overlay";
import closeIcon from "./toast-icons/close.svg";
import errorIcon from "./toast-icons/error.svg";

export type ProjectConfigErrorToastProps = {
  testID?: string;
};

const RETRY_SOURCE = "projectConfigError:retry";
const META = "text-[12.5px] leading-[18px] text-muted-foreground";

export function ProjectConfigErrorToast(props: ProjectConfigErrorToastProps = {}) {
  const error = select(useConfigStore, (state) => state.projectConfigErrors[state.activeDirectoryKey]);
  const retrying = signal(false);
  const notice = computed(() => ({ error: error(), retrying: retrying(), locale: locale() }));
  const dismissed = signal<ReturnType<typeof notice> | undefined>(undefined);
  const open = () => notice().error !== undefined && dismissed() !== notice();
  const close = () => dismissed.set(notice());
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;

  const retry = async () => {
    if (retrying()) return;
    const { activeDirectoryKey: directory, loadProviders, loadAgents } = useConfigStore.getState();
    retrying.set(true);
    try {
      await Promise.all([
        loadProviders({ directory, source: RETRY_SOURCE }),
        loadAgents({ directory, source: RETRY_SOURCE }),
      ]);
    } finally {
      retrying.set(false);
    }
  };

  return (
    <If when={open()}>
      <View class="absolute inset-x-6 bottom-6 z-50 items-end" style={{ direction: direction(), pointerEvents: "box-none" }}>
        <Toast
          testID={props.testID}
          transitionStatus="present"
          accessibilityLabel={[t("projectConfigError.toast.title"), error()?.path ?? t("projectConfigError.toast.unknownFile"), error()?.message, t("projectConfigError.toast.hint")].filter(Boolean).join(". ")}
          onDismissRequest={close}
          swipeDirection={direction() === "rtl" ? "left" : "right"}
          class="relative w-[22.25rem] max-w-full gap-2 rounded-xl bg-surface-elevated px-3.5 py-3 text-foreground antialiased shadow-[0_1px_2px_-0.5px_rgba(0,0,0,0.08),0_4px_8px_-2px_rgba(0,0,0,0.08),0_12px_20px_-4px_rgba(0,0,0,0.08)] dark:shadow-[0_1px_1px_-0.5px_rgba(0,0,0,0.22),0_3px_3px_-1.5px_rgba(0,0,0,0.20),0_6px_6px_-3px_rgba(0,0,0,0.16)]"
        >
          <View class="pointer-events-none absolute inset-x-3 top-0 h-px bg-white/80 dark:bg-white/12" />
          <Edge radius={12} class="border border-black/4 dark:border-white/8" />
          <View class="pointer-events-none absolute -inset-px rounded-[13px] border border-black/10 dark:border-black/36" />
          <View
            testID={part("close")}
            role="button"
            accessibilityLabel={t("dialog.common.actions.close")}
            onPress={close}
            class="absolute -top-1.5 -start-1.5 z-10 size-5 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
          >
            <View class="relative size-5 rounded-full bg-surface-background dark:bg-surface-elevated">
              <HairlineRing radius={10} class="inset-ring-foreground/16 dark:inset-ring-foreground/14" />
              <Image src={closeIcon} class="size-5 tint-current" />
            </View>
          </View>
          <View class="flex-row items-start gap-2">
            <View testID={part("icon")} class="me-0.5 h-6 w-5 shrink-0 items-center justify-center">
              <Image src={errorIcon} class="size-5 text-status-error tint-current" />
            </View>
            <View class="min-w-0 shrink">
              <View testID={part("title")} class="py-0.5">
                <Text class="text-[13.5px] leading-[20px] font-medium text-foreground">{t("projectConfigError.toast.title")}</Text>
              </View>
              <View testID={part("description")} class="min-w-0 gap-1">
                <Text testID={part("path")} class={`break-all font-mono ${META}`}>{error()?.path ?? t("projectConfigError.toast.unknownFile")}</Text>
                <If when={error()?.message}>
                  <ScrollableOverlay
                    testID={part("message")}
                    outerClass="max-h-40"
                    class="max-h-40"
                    fillContainer={false}
                    disableHorizontal
                  >
                    <Text class={`whitespace-pre-wrap break-words font-mono ${META}`}>{error()?.message}</Text>
                  </ScrollableOverlay>
                </If>
                <Text testID={part("hint")} class={META}>{t("projectConfigError.toast.hint")}</Text>
              </View>
            </View>
          </View>
          <Button
            testID={part("action")}
            size="xs"
            class="self-end"
            label={retrying() ? t("projectConfigError.toast.retrying") : t("projectConfigError.toast.retry")}
            onPress={() => void retry()}
          />
        </Toast>
      </View>
    </If>
  );
}
