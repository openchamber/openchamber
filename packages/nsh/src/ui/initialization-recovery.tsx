import { computed, Scroll, signal, Text, View } from "nsh";

import type { getInitRecoveryDescriptionKey, StartupDiagnostics } from "@/lib/startupDiagnostics";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { OutdatedServerNotice } from "./outdated-server-notice";
import type { OutdatedServerNoticeProps } from "./outdated-server-notice";

const TITLE = "text-[14px] leading-[20px] tracking-[-0.35px] font-normal max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:tracking-[-0.4px]";
const DESCRIPTION = "text-[14px] leading-[21px] font-normal max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[24px]";
const META = "text-[12.5px] leading-[18px] font-normal max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

export type InitialRecovery = {
  descriptionKey: ReturnType<typeof getInitRecoveryDescriptionKey>;
  diagnostics?: StartupDiagnostics | null;
  failureMessage?: string | null;
  outdatedServerVersion?: string | null;
};

export function InitializationRecovery(props: {
  recovery?: InitialRecovery;
  retry?: () => Promise<void>;
  serverUpdate?: Pick<OutdatedServerNoticeProps, "checkConnectedServerForUpdates" | "webUpdate">;
  testID?: string;
}) {
  const busy = signal(false);
  const retry = async () => {
    if (busy() || !props.retry) return;
    busy.set(true);
    try {
      await props.retry();
    } finally {
      busy.set(false);
    }
  };
  const outdated = computed(() => props.recovery?.outdatedServerVersion ?? null);
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  return (
    <Scroll testID={props.testID} class="h-full bg-background" contentClass="min-h-full items-center justify-center px-6 py-6">
      {() => {
        const outdatedServerVersion = outdated();
        const recovery = outdatedServerVersion ? undefined : props.recovery;
        const { diagnostics, failureMessage, descriptionKey } = recovery ?? {};
        const issue = diagnostics ? null : failureMessage;
        return (
          <View class="w-full max-w-xl shrink-0 items-center gap-4">
            {outdatedServerVersion ? <OutdatedServerNotice version={outdatedServerVersion} checkConnectedServerForUpdates={props.serverUpdate?.checkConnectedServerForUpdates} webUpdate={props.serverUpdate?.webUpdate} testID={id("outdated")} /> : (
              <>
                <View class="items-center gap-2">
                  <Text testID={id("title")} role="header" accessibilityLevel={1} class={`${TITLE} text-center text-foreground`}>{t("startup.initRecovery.title")}</Text>
                  <Text testID={id("description")} class={`${DESCRIPTION} text-center text-muted-foreground`}>{t(descriptionKey ?? "startup.initRecovery.unexpected")}</Text>
                </View>
                {issue ? (
                  <View class="w-full min-w-0" accessibilityLiveRegion="polite">
                    <Text class={`${META} text-muted-foreground`}>{t("startup.initRecovery.lastError")}</Text>
                    <Scroll class="max-h-56 rounded-md bg-surface-muted" contentClass="px-3 py-2">
                      <Text class={`font-mono ${META} text-muted-foreground`}>{issue}</Text>
                    </Scroll>
                  </View>
                ) : null}
                {diagnostics ? (
                  <View class="w-full min-w-0 gap-3" accessibilityLiveRegion="polite">
                    {diagnostics.binary ? (
                      <View>
                        <Text class={`${META} text-muted-foreground`}>{t("startup.initRecovery.binary")}</Text>
                        <Text class={`font-mono ${META}`}>{diagnostics.binary}</Text>
                      </View>
                    ) : null}
                    {diagnostics.error ? (
                      <View>
                        <Text class={`${META} text-muted-foreground`}>{t("startup.initRecovery.error")}</Text>
                        <Scroll class="max-h-56">
                          <Text class={`font-mono ${META} text-status-error`}>{diagnostics.error}</Text>
                        </Scroll>
                      </View>
                    ) : null}
                  </View>
                ) : null}
              </>
            )}
            <Button testID={id("retry")} variant={outdatedServerVersion ? "outline" : "default"} onPress={retry} disabled={busy()}>
              <Text>{t(busy() ? "startup.initRecovery.retrying" : "startup.initRecovery.retry")}</Text>
            </Button>
          </View>
        );
      }}
    </Scroll>
  );
}
