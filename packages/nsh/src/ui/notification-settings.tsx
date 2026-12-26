import { cleanup, computed, signal, Text, View } from "nsh";

import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { useUIStore } from "@/stores/useUIStore";

import { heldAnswer } from "../host/held-answer";
import type { HeldAnswer } from "../host/held-answer";
import { trackRead } from "../host/open-reads";
import { t, template } from "../lib/i18n";
import { storeFields } from "../lib/store-fields";
import { select, snapshot } from "../state/bind";
import { Button } from "./button";
import { waitingBlink } from "./clock";
import { ExtensionNotificationSettings } from "./extension-notification-settings";
import { Input } from "./input/input";
import { JevAccessNote } from "./jev-access-note";
import {
  SETTINGS_OPTION_STACK_CLASS,
  SettingsCheckboxRow,
  SettingsGroupTitle,
  SettingsNewBadge,
  SettingsSection,
  SettingsTwoColumn,
} from "./settings-section";
import { toast } from "./toast";

export type NotificationRuntime = "browser" | "desktop" | "vscode" | "native";

export type NotificationPermissionState = "default" | "granted" | "denied";

export type PushEnableResult =
  | { status: "enabled" }
  | { status: "unsupported" }
  | { status: "api-unavailable" }
  | { status: "permission-denied" }
  | { status: "key-failed" }
  | { status: "rejected" }
  | { status: "failed"; description?: string };

export type PushDisableResult = { status: "disabled" } | { status: "not-subscribed" } | { status: "api-unavailable" };

export type BrowserPush = {
  supported: boolean;
  isSubscribed: () => Promise<boolean>;
  held?: HeldAnswer<boolean>;
  enable: (requestPermission: () => Promise<NotificationPermissionState>) => Promise<PushEnableResult>;
  disable: () => Promise<PushDisableResult>;
};

export type NotificationSettingsProps = {
  runtime?: NotificationRuntime;
  notificationPermission?: NotificationPermissionState;
  requestNotificationPermission?: () => Promise<NotificationPermissionState>;
  browserPush?: BrowserPush;
  pushLocalOnly?: "device" | "server" | null;
  jevBlocked?: boolean;
  testID?: string;
};

type TemplateEvent = "completion" | "error" | "question" | "subtask" | "workDone" | "waitingOnYou";

const TEMPLATE_VARIABLES = ["{project_name}", "{worktree}", "{branch}", "{session_name}", "{agent_name}", "{model_name}", "{last_message}"];

const templateLabel = (event: TemplateEvent) => {
  switch (event) {
    case "completion":
      return t("settings.notifications.page.template.event.completion");
    case "subtask":
      return t("settings.notifications.page.template.event.subtask");
    case "error":
      return t("settings.notifications.page.template.event.error");
    case "question":
      return t("settings.notifications.page.template.event.question");
    case "workDone":
      return t("settings.notifications.workDone.label");
    case "waitingOnYou":
      return t("settings.notifications.waitingOnYou.label");
  }
};

const defaultTitle = (event: TemplateEvent) => {
  switch (event) {
    case "completion":
      return template("settings.notifications.page.template.defaults.completion.title");
    case "error":
      return template("settings.notifications.page.template.defaults.error.title");
    case "question":
      return template("settings.notifications.page.template.defaults.question.title");
    case "subtask":
      return template("settings.notifications.page.template.defaults.subtask.title");
    case "workDone":
      return template("settings.notifications.workDone.label");
    case "waitingOnYou":
      return template("settings.notifications.waitingOnYou.label");
  }
};

const defaultMessage = (event: TemplateEvent) => {
  switch (event) {
    case "completion":
      return template("settings.notifications.page.template.defaults.completion.message");
    case "error":
      return template("settings.notifications.page.template.defaults.error.message");
    case "subtask":
      return template("settings.notifications.page.template.defaults.subtask.message");
    default:
      return template("settings.notifications.page.template.defaults.question.message");
  }
};

const part = (testID: string | undefined, suffix: string) => (testID ? `${testID}-${suffix}` : undefined);

export function NotificationSettings(props: NotificationSettingsProps) {
  const runtime = () => props.runtime ?? "browser";
  const isDesktop = () => runtime() === "desktop";
  const isVSCode = () => runtime() === "vscode";
  const isNativeApp = () => runtime() === "native";
  const isBrowser = () => runtime() === "browser";
  const ui = storeFields(useUIStore, [
    "notificationTemplates", "notificationMode", "suppressMobilePushWhileDesktopActive", "notifyOnCompletion", "notifyOnWorkDone",
    "notifyOnWaitingOnYou", "notifyOnPullRequests", "notifyOnSubtasks", "notifyOnError", "notifyOnQuestion",
  ]);
  const nativeNotificationsEnabled = select(useUIStore, (state) => state.nativeNotificationsEnabled);
  const notificationTemplates = () => ui.notificationTemplates;
  const jevBlocked = () => props.jevBlocked === true;

  const notificationPermission = signal<NotificationPermissionState>(props.notificationPermission ?? "default");
  const pushSupported = signal(false);
  const pushSubscribed = signal(false);
  const subscription = props.browserPush?.held ?? heldAnswer<boolean>();
  const pushBusy = signal(false);
  const pushBlink = waitingBlink(pushBusy);
  const requestPermission = async (): Promise<NotificationPermissionState> => {
    const next = props.requestNotificationPermission ? await props.requestNotificationPermission() : notificationPermission();
    notificationPermission.set(next);
    return next;
  };

  if (isBrowser()) {
    const push = props.browserPush;
    pushSupported.set(push?.supported === true);
    if (push?.supported) {
      cleanup(subscription.follow(
        () => trackRead("push-subscription", push.isSubscribed()),
        (subscribed) => pushSubscribed.set(subscribed),
        () => {
          subscription.forget();
          pushSubscribed.set(false);
        },
      ));
    }
  }

  const handleToggleChange = async (checked: boolean) => {
    const store = snapshot(useUIStore);
    if (!isBrowser()) {
      store.setNativeNotificationsEnabled(checked);
      return;
    }
    if (checked && notificationPermission() === "default") {
      try {
        const permission = await requestPermission();
        if (permission === "granted") {
          store.setNativeNotificationsEnabled(true);
        } else {
          toast.error(t("settings.notifications.page.toast.permissionDenied.title"), {
            description: t("settings.notifications.page.toast.permissionDenied.description"),
          });
        }
      } catch {
        toast.error(t("settings.notifications.page.toast.requestPermissionFailed"));
      }
    } else if (checked && notificationPermission() === "granted") {
      store.setNativeNotificationsEnabled(true);
    } else {
      store.setNativeNotificationsEnabled(false);
    }
  };

  const localOnlyDevice = () => props.pushLocalOnly === "device";
  const pushLocalOnlyHint = () =>
    props.pushLocalOnly === "device"
      ? t("settings.notifications.page.delivery.localOnlyDevice")
      : props.pushLocalOnly === "server"
        ? t("settings.notifications.page.delivery.localOnlyServer")
        : undefined;

  const canShowNotifications = () =>
    isDesktop() || isVSCode() || (isNativeApp() && !localOnlyDevice()) || (isBrowser() && notificationPermission() === "granted");
  const showEvents = computed(() => nativeNotificationsEnabled() && canShowNotifications());

  const updateTemplate = (event: TemplateEvent, field: "title" | "message", value: string) => {
    snapshot(useUIStore).setNotificationTemplates((current) => ({
      ...current,
      [event]: { ...current[event], [field]: value },
    }));
  };

  const handleTestNotification = async () => {
    const apis = getRegisteredRuntimeAPIs();
    if (!apis?.notifications) {
      toast.error(t("settings.notifications.page.toast.notificationsApiUnavailable"));
      return;
    }
    try {
      const success = await apis.notifications.notifyAgentCompletion({
        title: t("settings.notifications.page.testNotification.title"),
        body: t("settings.notifications.page.testNotification.body"),
        tag: "openchamber-test",
      });
      if (success) toast.success(t("settings.notifications.page.toast.testNotificationSent"));
      else toast.error(t("settings.notifications.page.toast.testNotificationFailed"));
    } catch {
      toast.error(t("settings.notifications.page.toast.testNotificationFailed"));
    }
  };

  const handleEnableBackgroundNotifications = async () => {
    const push = props.browserPush;
    if (!pushSupported() || !push) {
      toast.error(t("settings.notifications.page.toast.pushUnsupported"));
      return;
    }
    pushBusy.set(true);
    try {
      subscription.forget();
      const result = await push.enable(requestPermission);
      switch (result.status) {
        case "enabled":
          subscription.keep(true);
          toast.success(t("settings.notifications.page.toast.backgroundEnabled"));
          return;
        case "unsupported":
          toast.error(t("settings.notifications.page.toast.pushUnsupported"));
          return;
        case "api-unavailable":
          toast.error(t("settings.notifications.page.toast.pushApiUnavailable"));
          return;
        case "permission-denied":
          toast.error(t("settings.notifications.page.toast.permissionDenied.title"), {
            description: t("settings.notifications.page.toast.permissionDenied.enableInBrowser"),
          });
          return;
        case "key-failed":
          toast.error(t("settings.notifications.page.toast.pushKeyLoadFailed"));
          return;
        case "rejected":
          toast.error(t("settings.notifications.page.toast.enableBackgroundFailed"));
          return;
        case "failed":
          toast.error(t("settings.notifications.page.toast.enableBackgroundFailed"), { description: result.description });
          return;
      }
    } finally {
      pushBusy.set(false);
    }
  };

  const handleDisableBackgroundNotifications = async () => {
    const push = props.browserPush;
    if (!pushSupported() || !push) {
      pushSubscribed.set(false);
      return;
    }
    pushBusy.set(true);
    try {
      subscription.forget();
      const result = await push.disable();
      if (result.status === "api-unavailable") {
        toast.error(t("settings.notifications.page.toast.pushApiUnavailable"));
        return;
      }
      subscription.keep(false);
      if (result.status === "disabled") toast.success(t("settings.notifications.page.toast.backgroundDisabled"));
    } finally {
      pushBusy.set(false);
    }
  };

  const templateEvents = (): readonly TemplateEvent[] =>
    isVSCode() ? ["completion", "subtask", "error", "question"] : ["completion", "workDone", "waitingOnYou", "subtask", "error", "question"];

  return (
    <>
      <SettingsSection testID={part(props.testID, "delivery")} settingsItem="notifications.delivery" title={t("settings.notifications.page.delivery.title")}>
        <View class={SETTINGS_OPTION_STACK_CLASS}>
          <SettingsCheckboxRow
            testID={part(props.testID, "enable")}
            checked={nativeNotificationsEnabled() && canShowNotifications()}
            onChange={(checked: boolean) => void handleToggleChange(checked)}
            label={t("settings.notifications.page.delivery.enableLabel")}
            disabled={localOnlyDevice()}
            description={pushLocalOnlyHint()}
            info={
              isBrowser()
                ? t("settings.notifications.page.delivery.browserPermissionHint")
                : isVSCode()
                  ? t("settings.notifications.page.delivery.vscodeHint")
                  : undefined
            }
            ariaLabel={t("settings.notifications.page.delivery.enableAria")}
            labelAccessory={
              showEvents() || localOnlyDevice() ? undefined : (
                <SettingsNewBadge
                  items={["notifications.events", ...(isVSCode() ? [] : ["notifications.pullRequests", "notifications.workDone", "notifications.waitingOnYou"])]}
                />
              )
            }
          />

          {!isVSCode() ? (
            <SettingsCheckboxRow
              testID={part(props.testID, "desktop-active")}
              settingsItem="notifications.desktop-active"
              checked={ui.suppressMobilePushWhileDesktopActive}
              onChange={(checked: boolean) => snapshot(useUIStore).setSuppressMobilePushWhileDesktopActive(checked)}
              label={t("settings.notifications.desktopActive.label")}
              ariaLabel={t("settings.notifications.desktopActive.label")}
              info={t("settings.notifications.desktopActive.info")}
            />
          ) : null}

          {showEvents() && !isNativeApp() ? (
            <>
              <SettingsCheckboxRow
                testID={part(props.testID, "focused")}
                checked={ui.notificationMode === "always"}
                onChange={(checked: boolean) => snapshot(useUIStore).setNotificationMode(checked ? "always" : "hidden-only")}
                label={t("settings.notifications.page.delivery.focusedLabel")}
                ariaLabel={t("settings.notifications.page.delivery.focusedAria")}
              />
              <View class="flex-row py-2">
                <Button
                  testID={part(props.testID, "test")}
                  variant="outline"
                  size="sm"
                  onPress={() => void handleTestNotification()}
                  label={t("settings.notifications.page.delivery.testAction")}
                />
              </View>
            </>
          ) : null}
        </View>

        {isBrowser() ? (
          <View class="mt-1">
            {notificationPermission() === "denied" ? (
              <Text testID={part(props.testID, "permission-denied")} class="mt-1 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error">
                {t("settings.notifications.page.delivery.permissionDenied")}
              </Text>
            ) : null}
            {notificationPermission() === "granted" && !nativeNotificationsEnabled() ? (
              <Text testID={part(props.testID, "permission-granted")} class="mt-1 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
                {t("settings.notifications.page.delivery.permissionGrantedButDisabled")}
              </Text>
            ) : null}
          </View>
        ) : null}
      </SettingsSection>

      {showEvents() ? (
        <SettingsSection testID={part(props.testID, "events")} settingsItem="notifications.events" title={t("settings.notifications.page.events.title")}>
          <View class={SETTINGS_OPTION_STACK_CLASS}>
            <SettingsCheckboxRow
              testID={part(props.testID, "completion")}
              checked={ui.notifyOnCompletion}
              onChange={(checked: boolean) => snapshot(useUIStore).setNotifyOnCompletion(checked)}
              label={t("settings.notifications.page.events.completionLabel")}
              ariaLabel={t("settings.notifications.page.events.completionAria")}
            />
            {!isVSCode() ? (
              <>
                <SettingsCheckboxRow
                  testID={part(props.testID, "work-done")}
                  settingsItem="notifications.workDone"
                  checked={ui.notifyOnWorkDone && !jevBlocked()}
                  disabled={jevBlocked()}
                  onChange={(checked: boolean) => snapshot(useUIStore).setNotifyOnWorkDone(checked)}
                  label={t("settings.notifications.workDone.label")}
                  info={t("settings.notifications.workDone.info")}
                />
                <SettingsCheckboxRow
                  testID={part(props.testID, "waiting-on-you")}
                  settingsItem="notifications.waitingOnYou"
                  checked={ui.notifyOnWaitingOnYou && !jevBlocked()}
                  disabled={jevBlocked()}
                  onChange={(checked: boolean) => snapshot(useUIStore).setNotifyOnWaitingOnYou(checked)}
                  label={t("settings.notifications.waitingOnYou.label")}
                  footer={<JevAccessNote />}
                />
                <SettingsCheckboxRow
                  testID={part(props.testID, "pull-requests")}
                  settingsItem="notifications.pullRequests"
                  checked={ui.notifyOnPullRequests}
                  onChange={(checked: boolean) => snapshot(useUIStore).setNotifyOnPullRequests(checked)}
                  label={t("settings.notifications.pullRequests.label")}
                  info={t("settings.notifications.pullRequests.info")}
                />
              </>
            ) : null}
            <SettingsCheckboxRow
              testID={part(props.testID, "subtasks")}
              checked={ui.notifyOnSubtasks}
              onChange={(checked: boolean) => snapshot(useUIStore).setNotifyOnSubtasks(checked)}
              label={t("settings.notifications.page.events.subtaskLabel")}
              ariaLabel={t("settings.notifications.page.events.subtaskAria")}
            />
            <SettingsCheckboxRow
              testID={part(props.testID, "errors")}
              checked={ui.notifyOnError}
              onChange={(checked: boolean) => snapshot(useUIStore).setNotifyOnError(checked)}
              label={t("settings.notifications.page.events.errorLabel")}
              ariaLabel={t("settings.notifications.page.events.errorAria")}
            />
            <SettingsCheckboxRow
              testID={part(props.testID, "questions")}
              checked={ui.notifyOnQuestion}
              onChange={(checked: boolean) => snapshot(useUIStore).setNotifyOnQuestion(checked)}
              label={t("settings.notifications.page.events.questionLabel")}
              ariaLabel={t("settings.notifications.page.events.questionAria")}
            />
          </View>
        </SettingsSection>
      ) : null}

      {isVSCode() ? null : <ExtensionNotificationSettings testID={part(props.testID, "extensions")} />}

      <If when={isBrowser()}>
        <SettingsSection testID={part(props.testID, "push")} settingsItem="notifications.push" title={t("settings.notifications.page.push.title")}>
          <SettingsCheckboxRow
            testID={part(props.testID, "push-enable")}
            checked={pushSupported() ? pushSubscribed() : false}
            disabled={!pushSupported()} busy={pushBusy()}
            onChange={(checked: boolean) => {
              if (checked) void handleEnableBackgroundNotifications();
              else void handleDisableBackgroundNotifications();
            }}
            label={t("settings.notifications.page.push.enableLabel")}
            description={!pushSupported() ? t("settings.notifications.page.push.unsupportedHint") : undefined}
            info={pushSupported() ? t("settings.notifications.page.push.supportedHint") : undefined}
            ariaLabel={t("settings.notifications.page.push.enableAria")}
            labelAccessory={
              pushBusy() ? (
                <View
                  testID={part(props.testID, "push-busy")}
                  accessibilityLabel={t("settings.notifications.page.push.loadingAria")}
                  class={`h-1.5 w-1.5 rounded-full bg-muted-foreground ${pushBlink() ? "opacity-40" : ""}`}
                />
              ) : null
            }
          />
        </SettingsSection>
      </If>

      {showEvents() && !isNativeApp() ? (
        <SettingsSection
          testID={part(props.testID, "templates")}
          title={t("settings.notifications.page.template.title")}
          description={
            <Text>
              {t("settings.notifications.page.template.variablesLabel")}
              {TEMPLATE_VARIABLES.map((variable) => (
                <>
                  {" "}
                  <Text class="font-mono text-syntax-variable">{variable}</Text>
                </>
              ))}
            </Text>
          }
        >
          <SettingsTwoColumn class="gap-2 md:grid-cols-2 md:gap-3 lg:gap-3">
            {templateEvents().map((event) => (
              <View testID={part(props.testID, `template-${event}`)} class="p-2">
                <SettingsGroupTitle class="capitalize">{templateLabel(event)}</SettingsGroupTitle>
                <View class="mt-1.5 gap-2">
                  <View>
                    <Text class="mb-1 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t("settings.notifications.page.template.field.title")}</Text>
                    <Input
                      testID={part(props.testID, `template-${event}-title`)}
                      size="compact"
                      value={notificationTemplates()[event]?.title ?? ""}
                      onChange={(value) => updateTemplate(event, "title", value)}
                      placeholder={defaultTitle(event)}
                      label={t("settings.notifications.page.template.field.title")}
                    />
                  </View>
                  <View>
                    <Text class="mb-1 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t("settings.notifications.page.template.field.message")}</Text>
                    <Input
                      testID={part(props.testID, `template-${event}-message`)}
                      size="compact"
                      value={notificationTemplates()[event]?.message ?? ""}
                      onChange={(value) => updateTemplate(event, "message", value)}
                      placeholder={defaultMessage(event)}
                      label={t("settings.notifications.page.template.field.message")}
                    />
                  </View>
                </View>
              </View>
            ))}
          </SettingsTwoColumn>
        </SettingsSection>
      ) : null}
    </>
  );
}
