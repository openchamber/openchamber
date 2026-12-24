import { resource, signal, Text, View } from "nsh";

import type { UpdateInfo } from "@/lib/desktop";
import { dict as englishDictionary } from "@/lib/i18n/messages/en";
import { currentIntlLocale, t, translate } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { UpdateDialog } from "./update-dialog";
import type { UpdateDialogProps, UpdateMessage } from "./update-dialog";

type UpdateOffer =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "available"; info: UpdateInfo }
  | { kind: "manual"; info: UpdateInfo | null; error: string | null };

export type ServerWebUpdate = Pick<UpdateDialogProps,
  "webState" | "error" | "unwritableDirectory" | "stillRunningVersion" | "onWebUpdate" | "onOpenExternal" | "onCopyCommand"
> & { onClosed?: () => void };

export type OutdatedServerNoticeProps = {
  version: string;
  initialOffer?: UpdateOffer;
  checkConnectedServerForUpdates?: (signal: AbortSignal) => Promise<UpdateInfo>;
  webUpdate?: ServerWebUpdate;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px]";
const isMessage = (key: string): key is I18nKey => Object.hasOwn(englishDictionary, key);
const dialogText: UpdateMessage = (key, values) => isMessage(key) ? translate(key, values) : key;
const nothing = () => {};

export function OutdatedServerNotice(props: OutdatedServerNoticeProps) {
  const resting = signal<UpdateOffer>(props.initialOffer ?? { kind: "idle" });
  const request = signal<number | null>(null);
  let requests = 0;
  const answer = resource(request, async (run, { signal: abort }): Promise<{ run: number; offer: UpdateOffer }> => {
    try {
      const info = props.checkConnectedServerForUpdates
        ? await props.checkConnectedServerForUpdates(abort)
        : { available: false, currentVersion: props.version };
      return { run, offer: info.available && !info.installBlocked ? { kind: "available", info } : { kind: "manual", info, error: null } };
    } catch (error) {
      return { run, offer: { kind: "manual", info: null, error: error instanceof Error ? error.message : null } };
    }
  });
  const offer = (): UpdateOffer => {
    const run = request();
    if (run === null) return resting();
    const latest = answer();
    return latest?.run === run ? latest.offer : { kind: "checking" };
  };

  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const checking = () => offer().kind === "checking";
  const buttonLabel = () => checking()
    ? t("startup.serverOutdated.checking")
    : t("onboarding.desktopRecovery.remoteIncompatible.updateServer");
  const manual = () => {
    const current = offer();
    return current.kind === "manual" ? current : null;
  };
  const available = () => {
    const current = offer();
    return current.kind === "available" ? current.info : null;
  };

  return (
    <View testID={props.testID} class="w-full items-center gap-3">
      <View class="max-w-full gap-2">
        <Text testID={id("title")} role="header" accessibilityLevel={1} class="text-[14px] leading-[20px] tracking-[-0.35px] text-center text-foreground">
          {t("startup.serverOutdated.title")}
        </Text>
        <Text testID={id("description")} class="text-[14px] leading-[21px] text-center text-muted-foreground">
          {t("startup.serverOutdated.description", { version: props.version })}
        </Text>
      </View>
      <Button
        testID={id("check")}
        class={`px-2.5 ${FOCUS_FILL}`}
        disabled={checking()}
        accessibilityLabel={buttonLabel()}
        onPress={() => {
          if (checking()) return;
          requests += 1;
          request.set(requests);
        }}
      >
        <>
          <Icon testID={id(checking() ? "checking-icon" : "download-icon")} name={checking() ? "loader" : "download"} class={checking() ? "animate-spin" : undefined} />
          <Text>{buttonLabel()}</Text>
        </>
      </Button>
      {manual() ? (
        <View testID={id("manual")} class="w-full gap-2 text-start">
          {!manual()?.info?.available ? (
            <Text testID={id("no-update-message")} class={`${META} text-status-error`}>{t("startup.serverOutdated.noUpdate")}</Text>
          ) : null}
          {manual()?.error ? (
            <Text testID={id("error-message")} class={`${META} text-muted-foreground`} style={{ writingDirection: "auto" }}>{manual()?.error}</Text>
          ) : null}
          {manual()?.info?.installBlocked === "opencode-version" ? (
            <Text testID={id("guidance")} class={`${META} text-status-warning`}>
              {t("updateDialog.openCodeTooOld", {
                version: manual()?.info?.version || "",
                required: manual()?.info?.requiredOpenCodeVersion || "",
                current: manual()?.info?.openCodeVersion || "",
              })}
            </Text>
          ) : manual()?.info?.installBlocked === "desktop-host" ? (
            <Text testID={id("guidance")} class={`${META} text-muted-foreground`}>
              {t("updateDialog.desktopHostInstall", { version: manual()?.info?.version || "" })}
            </Text>
          ) : (
            <>
              <Text testID={id("guidance")} class={`${META} text-muted-foreground`}>
                {t("onboarding.desktopRecovery.remoteIncompatible.manualUpdate")}
              </Text>
              <View testID={id("command")} class="rounded-[7px] bg-surface-muted px-3 py-2" style={{ direction: "ltr" }}>
                <Text class="select-text font-mono text-sm leading-[20px] text-start text-foreground" style={{ writingDirection: "ltr" }}>
                  {manual()?.info?.updateCommand || "openchamber update"}
                </Text>
              </View>
            </>
          )}
        </View>
      ) : null}
      <UpdateDialog
        open={available() !== null}
        onOpenChange={(open) => {
          if (open) return;
          resting.set({ kind: "idle" });
          request.set(null);
          props.webUpdate?.onClosed?.();
        }}
        info={available()}
        t={dialogText}
        locale={currentIntlLocale()}
        downloading={false}
        downloaded={false}
        progress={null}
        error={props.webUpdate?.error ?? null}
        onDownload={nothing}
        onRestart={nothing}
        runtimeType="web"
        webState={props.webUpdate?.webState}
        unwritableDirectory={props.webUpdate?.unwritableDirectory}
        stillRunningVersion={props.webUpdate?.stillRunningVersion}
        onWebUpdate={props.webUpdate?.onWebUpdate}
        onOpenExternal={props.webUpdate?.onOpenExternal}
        onCopyCommand={props.webUpdate?.onCopyCommand}
      />
    </View>
  );
}
