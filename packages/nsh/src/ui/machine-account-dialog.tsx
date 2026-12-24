import { computed, platform, Text, untracked, View } from "nsh";
import type { Accessor, JSX } from "nsh";

import { kindLabel } from "@/lib/account/syncKinds";
import type { MachineProvisionJob } from "@/lib/locations/machine-work-api";
import type { Machine } from "@/lib/locations/nodes-api";

import { t, translate } from "../lib/i18n";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogRootContext, DialogTitle } from "./dialog/dialog";
import type { DialogContentProps } from "./dialog/dialog";
import { Icon } from "./icon";
import { OverlayScroll } from "./overlay-scrollbar/overlay-scrollbar";
import { Spinner } from "./spinner";
import { TooltipContent } from "./tooltip";

export type MachineAccountJobState = {
  job?: MachineProvisionJob | null;
  starting?: boolean;
  requestErrorText?: string | null;
  start?: () => void | Promise<void>;
  confirmMatch?: () => void | Promise<void>;
};

export type MachineAccountDialogProps = {
  machine: Pick<Machine, "id" | "name">;
  autoStart: boolean;
  onClose: () => void;
  accountJob?: (machineId: string, autoStart: boolean) => Accessor<MachineAccountJobState>;
  cancelMachineAccountJob?: (machineId: string) => void | Promise<void>;
  openExternalUrl?: (url: string) => void | Promise<boolean>;
  jobErrorText?: (error: NonNullable<MachineProvisionJob["error"]>) => string;
  presentation?: Pick<DialogContentProps, "layerStyle" | "sheet">;
  testID?: string;
};

const LOGIN_NAMES = new Map([
  ["github", "GitHub"], ["gitlab", "GitLab"], ["gitea", "Gitea"], ["forgejo", "Forgejo"], ["linear", "Linear"],
  ["chatgpt", "ChatGPT"], ["openai", "OpenAI"], ["xai", "xAI"], ["opencode", "OpenCode"], ["claude-code", "Claude"],
]);

const LABEL = "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const CODE = `rounded-sm bg-surface-elevated px-2 py-1 font-mono text-foreground ${LABEL}`;

type StepState = "waiting" | "active" | "done" | "failed";

function Step(props: { state: StepState; title: string; testID?: string; hasDetails: boolean; children?: JSX.Element }) {
  return (
    <View testID={props.testID} class="gap-1">
      <View testID={props.testID && `${props.testID}-heading`} class="flex-row items-center gap-2">
        <View class="size-4 shrink-0 items-center justify-center" accessibilityElementsHidden>
          {props.state === "active" ? <Spinner /> : props.state === "done" ? (
            <Icon name="check" class="text-status-success-text" />
          ) : props.state === "failed" ? (
            <Icon name="error-warning" class="text-status-error-text" />
          ) : <View class="size-1.5 rounded-full bg-muted-foreground" />}
        </View>
        <Text class={`${LABEL} min-w-0 shrink ${props.state === "waiting" ? "text-muted-foreground" : ""}`}>{props.title}</Text>
      </View>
      <If when={props.hasDetails}><View class={`gap-2 ps-6 text-muted-foreground ${META}`}>{props.children}</View></If>
    </View>
  );
}

function hint(text: string) {
  return <TooltipContent><Text>{text}</Text></TooltipContent>;
}

function AccountSteps(props: {
  name: string;
  job: MachineProvisionJob;
  id: (part: string) => string | undefined;
  openApproval: (url: string) => void;
  confirmMatch: () => void;
}) {
  const job = () => props.job;
  const account = () => job().account;
  const signIn = () => job().signIn;
  const signInUrl = () => signIn()?.verificationUriComplete ?? signIn()?.verificationUri;
  const failed = () => job().state === "failed" && job().error !== null;
  const showConsent = () => job().state === "running" && job().awaitingConsent;
  const showSignIn = () => !!signIn() && !account();
  const keysPending = () => !!account() && !job().keysReady;
  const enrolment = () => job().enrolment;
  const match = () => enrolment()?.match;
  const showStorage = () => keysPending() && job().storageNotSetUp;
  const showMatch = () => keysPending() && !!match() && job().awaitingMatch;
  const showEnrolmentCode = () => keysPending() && !!enrolment() && !match() && !job().invited;
  const showInvited = () => keysPending() && !!enrolment() && job().invited;
  const syncOff = () => job().state === "done" && job().syncOff;
  const synced = () => job().synced;
  const syncing = computed(() => job().syncing?.map((kind) => kindLabel(translate, kind)).join(", ") ?? "");
  const held = () => synced()?.held ?? 0;
  const showLogins = () => job().state === "done" && job().logins.length > 0;

  return (
    <View role="list" testID={props.id("steps")} class={`gap-3 ${!showLogins() && !syncing() && held() <= 0 ? "pb-1" : ""}`}>
      <Step
        testID={props.id("sign-in")}
        state={account() ? "done" : failed() ? "failed" : "active"}
        title={account() ? t("machineWork.account.signedIn", { email: account()?.email ?? "" }) : t("machineWork.account.signIn")}
        hasDetails={showConsent() || showSignIn()}
      >
        <If when={showConsent()}><Text testID={props.id("consent")}>{t("machineWork.account.confirmThere", { name: props.name })}</Text></If>
        <If when={showSignIn()}>
          <>
            <Text testID={props.id("sign-in-hint")}>{t("machineWork.account.signInHint")}</Text>
            <View class="flex-row items-center gap-3">
              <Text testID={props.id("sign-in-code")} class={CODE}>{signIn()?.userCode}</Text>
              <If when={signInUrl() !== undefined && signInUrl() !== ""}>
                <Button
                  testID={props.id("approval")}
                  class="px-2"
                  size="sm"
                  variant="outline"
                  accessibilityLabel={t("machineWork.account.openApproval")}
                  onPress={() => {
                    const url = signInUrl();
                    if (url) props.openApproval(url);
                  }}
                >
                  <View accessibilityElementsHidden><Icon name="external-link" /></View>
                  <Text>{t("machineWork.account.openApproval")}</Text>
                </Button>
              </If>
            </View>
          </>
        </If>
      </Step>
      <Step
        testID={props.id("keys")}
        state={!account() ? "waiting" : job().keysReady ? "done" : failed() ? "failed" : "active"}
        title={job().keysReady ? t("machineWork.account.keysReady") : t("machineWork.account.keys")}
        hasDetails={showStorage() || showMatch() || showEnrolmentCode() || showInvited()}
      >
        <If when={showStorage()}><Text testID={props.id("storage-hint")}>{t("machineWork.account.storageNotSetUp")}</Text></If>
        <If when={showMatch()}>
          <>
            <Text testID={props.id("match-hint")}>{t("machineWork.account.matchPick", { code: `${match()?.slice(0, 3)} ${match()?.slice(3)}` })}</Text>
            <Button
              testID={props.id("match")}
              class="self-start"
              size="sm"
              variant="outline"
              label={t("machineWork.account.matchSeen")}
              onPress={() => props.confirmMatch()}
            />
          </>
        </If>
        <If when={showEnrolmentCode()}>
          <>
            <Text testID={props.id("keys-hint")}>{t("machineWork.account.keysApprove")}</Text>
            <Text testID={props.id("enrolment-code")} class={`self-start ${CODE}`}>{enrolment()?.code}</Text>
          </>
        </If>
        <If when={showInvited()}><Text testID={props.id("invited-hint")}>{t("machineWork.account.keysFromHere")}</Text></If>
      </Step>
      <Step
        testID={props.id("sync")}
        state={!job().keysReady ? "waiting" : synced() || syncOff() ? "done" : failed() ? "failed" : "active"}
        title={(synced()?.kinds ?? 0) > 0 ? t("machineWork.account.synced")
          : synced() || syncOff() ? t("machineWork.account.syncOff") : t("machineWork.account.sync")}
        hasDetails={!!syncing() || held() > 0}
      >
        <If when={syncing() !== ""}><Text testID={props.id("syncing-label")} class="line-clamp-1" tooltip={hint(syncing())} style={{ writingDirection: "auto" }}>{syncing()}</Text></If>
        <If when={held() > 0}><Text testID={props.id("held")}>{t("machineWork.account.held", { count: held() })}</Text></If>
      </Step>
      {showLogins() && (
        <Step testID={props.id("logins")} state="waiting" title={t("machineWork.account.signInHereToo")} hasDetails>
          <Text testID={props.id("logins-hint")}>{t("machineWork.account.signInHereTooHint")}</Text>
          <View role="list" class="gap-0.5">
            {job().logins.map((login) => (
              <Text
                testID={props.id(`login-${login.provider}:${login.account}`)}
                class="line-clamp-1 text-foreground"
                tooltip={login.label ? hint(login.label) : undefined}
              >
                {`${LOGIN_NAMES.get(login.provider) ?? login.provider} · `}<Text style={{ writingDirection: "auto" }}>{login.label}</Text>
              </Text>
            ))}
          </View>
        </Step>
      )}
    </View>
  );
}

export function MachineAccountDialog(props: MachineAccountDialogProps) {
  const overDialog = DialogRootContext() !== null;
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const accountJob = untracked(() => props.accountJob?.(props.machine.id, props.autoStart)) ?? (() => undefined);
  const job = () => accountJob()?.job;
  const running = () => job()?.state === "running";
  const done = () => job()?.state === "done";
  const starting = () => accountJob()?.starting === true;
  const error = () => job()?.state === "failed" ? job()?.error : null;
  const jobFailure = () => {
    const failed = error();
    return failed ? props.jobErrorText?.(failed) ?? failed.message : null;
  };
  const requestFailure = () => accountJob()?.requestErrorText;
  const startLabel = () => job() ? t("machineWork.account.retry") : t("machineWork.account.start");
  const close = () => props.onClose();
  const sheet = () => props.presentation?.sheet ?? platform.idiom === "phone";
  const cancel = async () => {
    try {
      if (running() && props.cancelMachineAccountJob) await props.cancelMachineAccountJob(props.machine.id);
    } finally {
      close();
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) close(); }}>
      <DialogContent
        testID={props.testID}
        backdropTestID={id("backdrop")}
        class="gap-0 p-0 sm:max-w-md"
        showCloseButton={false}
        closeOnBackdropPress={!overDialog}
        sheet={sheet()}
        layerStyle={props.presentation?.layerStyle}
      >
        <OverlayScroll fitContent class="shrink" contentClass={`relative gap-4 ${sheet() ? "p-4" : "p-5"}`}>
          <DialogHeader testID={id("header")}>
            <DialogTitle testID={id("title")}>{t("machineWork.account.title", { name: props.machine.name })}</DialogTitle>
            <DialogDescription testID={id("description")}>{t("machineWork.account.description")}</DialogDescription>
          </DialogHeader>
          <If when={job()}>{(current) => (
            <AccountSteps
              job={current()}
              name={props.machine.name}
              id={id}
              openApproval={(url) => void props.openExternalUrl?.(url)}
              confirmMatch={() => void accountJob()?.confirmMatch?.()}
            />
          )}</If>
          <View
            testID={id("status")}
            accessibilityLiveRegion="polite"
            accessibilityLabel={[jobFailure(), requestFailure()].filter(Boolean).join(" ") || undefined}
            class={`min-h-[18px] max-[1025px]:pointer-coarse:min-h-[23px] text-destructive ${META}`}
          >
            <If when={error()}><Text testID={id("job-error")} style={{ writingDirection: "auto" }}>{jobFailure()}</Text></If>
            <If when={requestFailure()}><Text testID={id("request-error")} style={{ writingDirection: "auto" }}>{requestFailure()}</Text></If>
          </View>
          <DialogFooter testID={id("footer")}>
            <If when={done()}><Button testID={id("done")} onPress={close} label={t("machineWork.done")} /></If>
            <If when={!done()}>
              <Button
                testID={id("cancel")}
                variant="outline"
                onPress={() => void cancel().catch(() => undefined)}
                label={running() ? t("settings.machines.cancel") : t("machineWork.close")}
              />
            </If>
            <If when={!done() && !running()}>
              <Button
                testID={id("start")}
                class={starting() ? "px-2.5" : undefined}
                disabled={starting()}
                accessibilityLabel={startLabel()}
                onPress={() => { if (!starting()) void accountJob()?.start?.(); }}
              >
                {starting() && <Spinner />}
                <Text>{startLabel()}</Text>
              </Button>
            </If>
          </DialogFooter>
          <View
            testID={id("close")}
            role="button"
            accessibilityLabel={t("dialog.common.actions.close")}
            onPress={close}
            class="absolute top-2.5 end-2.5 z-10 size-7 max-[1025px]:pointer-coarse:size-9 items-center justify-center rounded-[7px] text-muted-foreground hover:text-foreground"
          >
            <View accessibilityElementsHidden><Icon name="close" /></View>
          </View>
        </OverlayScroll>
      </DialogContent>
    </Dialog>
  );
}
