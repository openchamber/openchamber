import { cleanup, computed, effect, Image, signal, Storage, Text, token, untracked, View } from "nsh";
import type { InputRef, JSX } from "nsh";
import { Input } from "nsh/base";

import { failedCheckState, initialGateState } from "@/components/auth/sessionAuthGateState";

import { dropFirstKeys } from "../desktop/first-keys";
import { phoneSurface } from "../host/phone-surface";
import { t } from "../lib/i18n";
import { captureRuntimeInstance, subscribeRuntimeEndpointChanged } from "../state/runtime-switch";
import { AccountSignIn, type AccountSignInProps } from "./account-sign-in";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { DesktopHostSwitcherInline } from "./desktop-host-switcher-inline";
import type { HostSwitcherComponent } from "./host-switcher-props";
import { FLOATING_SHADOW } from "./elevation";
import { Icon } from "./icon";
import { icons } from "./icons";
import { FIELD_SURFACE, FieldEdges } from "./input/input";
import { toast } from "./toast";

export type GateStatus = { kind: "authenticated" } | {
  kind: "locked";
  tunnelLocked?: boolean;
  accountLogin?: { available?: boolean; ended?: string };
} | { kind: "rate-limited"; retryAfter?: number } | { kind: "error" };

export type GatePasskeyStatus = { enabled: boolean; hasPasskeys: boolean };

export type SessionAuthHost = {
  skipAuth?: boolean;
  showHostSwitcher?: boolean;
  HostSwitcher?: HostSwitcherComponent;
  localWindowTrusted?: () => boolean;
  checkStatus: (signal: AbortSignal) => Promise<GateStatus>;
  submitPassword: (password: string, trustDevice: boolean, signal: AbortSignal) => Promise<GateStatus>;
  homeReady?: () => boolean;
  resolveHome?: () => Promise<void>;
  syncPreferences?: (bootstrap: boolean) => Promise<void>;
  sessionState?: () => "ok" | "expired" | "reauthenticating";
  markAuthenticated?: () => void;
  supportsPasskeys?: boolean;
  passkeyStatus?: (signal: AbortSignal) => Promise<GatePasskeyStatus>;
  authenticatePasskey?: (trustDevice: boolean, signal: AbortSignal) => Promise<void>;
  registerPasskey?: (signal: AbortSignal) => Promise<void>;
  AccountSignIn?: (props: Pick<AccountSignInProps, "reported" | "tunnel">) => JSX.Element;
};

type ShellProps = { children?: JSX.Element; testID?: string };
type SessionAuthGateProps = ShellProps & { auth?: SessionAuthHost };

const TRUST_DEVICE_STORAGE_KEY = "openchamber.uiAuth.trustDevice";
const NO_PASSKEYS = { enabled: false, hasPasskeys: false };
const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const part = (root: string | undefined, name: string) => root ? `${root}-${name}` : undefined;

export function AuthShell(props: ShellProps) {
  return (
    <View testID={props.testID} class="relative min-h-0 w-full flex-1 items-center justify-center overflow-hidden bg-background text-foreground">
      <View class="pointer-events-none absolute" accessibilityElementsHidden style={{ left: "-70%", top: "-160%", width: "240%", height: "280%", backgroundImage: `radial-gradient(closest-side at 50% 50%, ${String(token("surface-overlay"))} 0%, transparent 68%)`, opacity: 0.55 }} />
      <View class="pointer-events-none absolute inset-0 bg-surface-subtle/22" accessibilityElementsHidden />
      <View class="relative z-10 w-full flex-row justify-center px-4 py-12 sm:px-6">
        {props.children}
      </View>
    </View>
  );
}

function HostSwitcher(props: { list?: HostSwitcherComponent; testID?: string }) {
  return (
    <View class="w-full max-w-xs">
      <DesktopHostSwitcherInline HostSwitcher={props.list} testID={part(props.testID, "servers")} />
      <Text class={`${MICRO} mt-1 text-center text-muted-foreground`}>{t("sessionAuth.locked.hostSwitcherHint")}</Text>
    </View>
  );
}

function ErrorScreen(props: { rateLimited: boolean; retryAfter?: number; showHostSwitcher: boolean; hosts?: HostSwitcherComponent; onRetry: () => void; testID?: string }) {
  const minutes = () => props.retryAfter ? Math.ceil(props.retryAfter / 60) : 1;
  return (
    <AuthShell testID={props.testID}>
      <View class="flex-col items-center gap-6 text-center">
        <View class="gap-2">
          <Text role="header" accessibilityLevel={1} class="text-[14px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-semibold text-destructive">
            {t(props.rateLimited ? "sessionAuth.error.rateLimitTitle" : "sessionAuth.error.networkTitle")}
          </Text>
          <Text class={`max-w-xs ${META} text-center text-muted-foreground`}>
            {props.rateLimited
              ? t(minutes() > 1 ? "sessionAuth.error.rateLimitDescriptionPlural" : "sessionAuth.error.rateLimitDescriptionSingle", { minutes: minutes() })
              : t("sessionAuth.error.networkDescription")}
          </Text>
        </View>
        <Button testID={part(props.testID, "retry")} class="w-full max-w-xs" label={t("sessionAuth.error.retry")} onPress={props.onRetry} />
        {!props.rateLimited && props.showHostSwitcher ? <HostSwitcher list={props.hosts} testID={props.testID} /> : null}
      </View>
    </AuthShell>
  );
}

export function SessionAuthGate(props: SessionAuthGateProps) {
  const state = signal(initialGateState(props.auth?.skipAuth === true, props.auth?.localWindowTrusted?.() === true));
  const password = signal("");
  const trust = signal(false);
  const submitting = signal(false);
  const error = signal("");
  const retryAfter = signal<number | undefined>(undefined);
  const tunnel = signal(false);
  const HostAccountSignIn = untracked(() => props.auth?.AccountSignIn) ?? AccountSignIn;
  const account = signal<Extract<GateStatus, { kind: "locked" }>["accountLogin"]>(undefined);
  const passkeys = signal(NO_PASSKEYS);
  const action = signal<"auth" | "register" | null>(null);
  const homeChecked = signal(false);
  let attempt = 0;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let operation = new AbortController();
  let checkOperation: AbortController | undefined;
  let ceremony: AbortController | undefined;
  let bootstrapped = false;
  let synced = false;
  let input: InputRef | undefined;
  let trustEdited = false;

  const resetRetry = () => {
    if (retryTimer !== undefined) clearTimeout(retryTimer);
    retryTimer = undefined;
    attempt = 0;
  };
  const clearCeremony = () => {
    ceremony?.abort();
    ceremony = undefined;
    action.set(null);
  };
  const reset = () => {
    operation.abort();
    checkOperation?.abort();
    clearCeremony();
    resetRetry();
    operation = new AbortController();
    password.set("");
    submitting.set(false);
    error.set("");
    retryAfter.set(undefined);
    tunnel.set(false);
    account.set(undefined);
    passkeys.set(NO_PASSKEYS);
    homeChecked.set(false);
    state.set(initialGateState(props.auth?.skipAuth === true, props.auth?.localWindowTrusted?.() === true));
  };

  function apply(status: GateStatus) {
    resetRetry();
    if (status.kind !== "authenticated") dropFirstKeys();
    if (status.kind === "authenticated") {
      if (props.auth?.sessionState?.() !== "ok") props.auth?.markAuthenticated?.();
      password.set("");
      error.set("");
    }
    if (status.kind === "locked") {
      synced = false;
      account.set(status.accountLogin);
    }
    retryAfter.set(status.kind === "rate-limited" ? status.retryAfter : undefined);
    tunnel.set(status.kind === "locked" && status.tunnelLocked === true);
    state.set(status.kind);
  }

  async function check() {
    const auth = props.auth;
    if (auth?.skipAuth) return;
    if (!auth) {
      dropFirstKeys();
      state.set("error");
      return;
    }
    checkOperation?.abort();
    const controller = new AbortController();
    checkOperation = controller;
    const stillCurrent = captureRuntimeInstance();
    if (state() !== "authenticated") state.set("pending");
    const [status, capabilities] = await Promise.all([
      auth.checkStatus(controller.signal).catch((): GateStatus => ({ kind: "error" })),
      auth.passkeyStatus?.(controller.signal).catch(() => NO_PASSKEYS) ?? NO_PASSKEYS,
    ]);
    if (controller.signal.aborted || !stillCurrent()) return;
    passkeys.set(capabilities);
    if (status.kind !== "error") {
      apply(status);
      return;
    }
    if (attempt >= 4) {
      const failed = failedCheckState(auth.localWindowTrusted?.() === true);
      if (failed !== "authenticated") dropFirstKeys();
      state.set(failed);
      tunnel.set(false);
      return;
    }
    attempt += 1;
    retryTimer = setTimeout(() => { retryTimer = undefined; void check(); }, 1500 * attempt);
  }

  const initialOperation = operation;
  void Storage.getItem(TRUST_DEVICE_STORAGE_KEY).then((stored) => {
    if (!trustEdited && !initialOperation.signal.aborted) trust.set(stored === "true");
  }).catch(() => undefined);
  void untracked(check);
  cleanup(subscribeRuntimeEndpointChanged(() => { reset(); void check(); }));
  cleanup(() => {
    operation.abort();
    checkOperation?.abort();
    ceremony?.abort();
    resetRetry();
  });

  effect(() => {
    if (props.auth?.sessionState?.() === "reauthenticating") untracked(() => void check());
  });
  effect(() => {
    if (state() === "authenticated" && props.auth?.homeReady?.()) homeChecked.set(true);
  });
  effect(() => {
    if (state() !== "authenticated" || props.auth?.skipAuth || homeChecked()) return;
    const resolve = props.auth?.resolveHome;
    let alive = true;
    const finish = () => { if (alive) homeChecked.set(true); };
    if (!resolve) return;
    const timeout = setTimeout(finish, 10_000);
    void resolve().then(finish, finish);
    return () => { alive = false; clearTimeout(timeout); };
  });
  effect(() => {
    if (state() !== "authenticated" || props.auth?.skipAuth || synced) return;
    synced = true;
    const bootstrap = !bootstrapped;
    bootstrapped = true;
    void props.auth?.syncPreferences?.(bootstrap);
  });
  effect(() => {
    if (state() === "locked" && !tunnel() && !submitting()) input?.focus();
  });

  const canSetup = () => props.auth?.supportsPasskeys === true && passkeys().enabled && !!props.auth?.registerPasskey;
  const canUse = () => props.auth?.supportsPasskeys === true && passkeys().enabled && passkeys().hasPasskeys && !!props.auth?.authenticatePasskey;

  async function register(auth: SessionAuthHost, stillCurrent: () => boolean) {
    const controller = new AbortController();
    ceremony = controller;
    action.set("register");
    try {
      await auth.registerPasskey?.(controller.signal);
      if (stillCurrent() && !controller.signal.aborted) toast.success(t("sessionAuth.toast.passkeyAdded"));
    } catch (failure) {
      if (!stillCurrent()) return;
      if (controller.signal.aborted || (failure instanceof Error && failure.name === "AbortError")) toast.message(t("sessionAuth.toast.passkeySetupCanceled"));
      else toast.error(failure instanceof Error ? failure.message : t("sessionAuth.error.passkeySetupFailed"));
    } finally {
      if (stillCurrent() && ceremony === controller) clearCeremony();
    }
  }

  async function unlock(enroll = false) {
    const auth = props.auth;
    const value = password();
    if (!auth || submitting() || tunnel() || !value) return;
    clearCeremony();
    const controller = operation;
    const current = captureRuntimeInstance();
    const stillCurrent = () => !controller.signal.aborted && current();
    submitting.set(true);
    error.set("");
    try {
      const result = await auth.submitPassword(value, trust(), controller.signal);
      if (!stillCurrent()) return;
      if (result.kind === "locked") {
        error.set(t("sessionAuth.error.incorrectPassword"));
        return;
      }
      if (result.kind === "authenticated" && enroll && canSetup()) await register(auth, stillCurrent);
      if (stillCurrent()) apply(result);
    } catch {
      if (stillCurrent()) state.set("error");
    } finally {
      if (stillCurrent()) submitting.set(false);
    }
  }

  async function usePasskey() {
    const authenticate = props.auth?.authenticatePasskey;
    if (!authenticate || submitting()) return;
    if (action()) return clearCeremony();
    const controller = new AbortController();
    const stillCurrent = captureRuntimeInstance();
    ceremony = controller;
    action.set("auth");
    error.set("");
    try {
      await authenticate(trust(), controller.signal);
      if (stillCurrent() && !controller.signal.aborted) apply({ kind: "authenticated" });
    } catch (failure) {
      if (stillCurrent() && !controller.signal.aborted && !(failure instanceof Error && failure.name === "AbortError")) {
        error.set(failure instanceof Error ? failure.message : t("sessionAuth.error.passkeySignInCanceled"));
      }
    } finally {
      if (ceremony === controller) clearCeremony();
    }
  }

  const setTrust = (checked: boolean) => {
    trustEdited = true;
    trust.set(checked);
    void Storage.setItem(TRUST_DEVICE_STORAGE_KEY, String(checked)).catch(() => undefined);
  };
  const trustDevice = () => (
    <View class="flex-row items-center gap-2" focusable={false} onPress={() => { if (!submitting()) setTrust(!trust()); }}>
      <Checkbox
        testID={part(props.testID, "trust-device")}
        checked={trust()}
        disabled={submitting()}
        onChange={setTrust}
        ariaLabel={t("sessionAuth.actions.trustDeviceAria")}
        class="size-4"
        iconClass="size-4"
      />
      <Text class={`${MICRO} text-center text-muted-foreground`}>{t("sessionAuth.actions.trustDevice")}</Text>
    </View>
  );

  const locked = () => (
    <AuthShell testID={props.testID}>
      <View class="w-full max-w-xs flex-col items-center gap-6">
        <View class="flex-col items-center gap-1">
          <Text role="header" accessibilityLevel={1} class="text-xl font-semibold text-center text-foreground">
            {t(tunnel() ? "sessionAuth.locked.tunnelTitle" : "sessionAuth.locked.unlockTitle")}
          </Text>
          <Text class={`${META} text-center text-muted-foreground`}>{t(tunnel() ? "sessionAuth.locked.tunnelDescription" : "sessionAuth.locked.passwordDescription")}</Text>
        </View>
        {!tunnel() ? (
          <View class="w-full gap-2">
            {canUse() ? (
              <Button testID={part(props.testID, "passkey")} variant="outline" class="w-full" disabled={submitting() || action() === "register"} onPress={() => void usePasskey()}>
                <Icon name={action() === "auth" ? "loader-4" : "lock-unlock"} class={`size-4 tint-current ${action() === "auth" ? "animate-spin" : ""}`} accessibilityElementsHidden />
                <Text>{t(action() === "auth" ? "sessionAuth.actions.cancelPasskey" : "sessionAuth.actions.usePasskey")}</Text>
              </Button>
            ) : null}
            <View class="flex-row items-center gap-2">
              <View class={`${FIELD_SURFACE} h-8 min-w-0 flex-1 flex-row items-center`}>
                <FieldEdges radius={7} invalid={!!error()} />
                <Image src={icons.lock} accessibilityElementsHidden class="absolute start-3 size-4 tint-current text-muted-foreground" />
                <Input
                  testID={part(props.testID, "password")}
                  ref={(ref) => { input = ref; }}
                  masked
                  selectTextOnFocus
                  autoFocus
                  autoComplete="current-password"
                  disabled={submitting()}
                  value={password()}
                  onChange={({ value }) => { password.set(value); error.set(""); }}
                  submitBehavior="submit"
                  onSubmit={() => void unlock()}
                  placeholder={t("sessionAuth.password.placeholder")}
                  accessibilityLabel={t("sessionAuth.password.placeholder")}
                  accessibilityState={{ invalid: !!error(), disabled: submitting() }}
                  accessibilityDescription={error() || undefined}
                  class="h-full w-full ps-10 pe-2.5 text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]"
                />
              </View>
              <Button
                testID={part(props.testID, "unlock")}
                size="icon"
                disabled={!password() || submitting()}
                accessibilityLabel={t(submitting() ? "sessionAuth.actions.unlockingAria" : "sessionAuth.actions.unlockAria")}
                onPress={() => void unlock()}
              >
                <Icon name={submitting() ? "loader-4" : "lock-unlock"} class={`size-4 tint-current ${submitting() ? "animate-spin" : ""}`} accessibilityElementsHidden />
              </Button>
            </View>
            <View class={`flex-row items-center pt-1 ${canSetup() ? "justify-between" : "justify-center"}`}>
              {trustDevice()}
              {canSetup() ? (
                <Button
                  testID={part(props.testID, "add-passkey")}
                  variant="ghost"
                  size="sm"
                  class="text-muted-foreground hover:text-foreground"
                  label={t(action() === "register" ? "sessionAuth.actions.cancelPasskeySetup" : "sessionAuth.actions.addPasskey")}
                  disabled={submitting()}
                  onPress={() => {
                    if (action()) clearCeremony();
                    else if (!password()) error.set(t("sessionAuth.error.enterPasswordForPasskey"));
                    else void unlock(true);
                  }}
                />
              ) : null}
            </View>
            {error() ? <Text testID={part(props.testID, "password-error")} class={`${META} text-destructive`}>{error()}</Text> : null}
          </View>
        ) : null}
        <HostAccountSignIn reported={account()} tunnel={tunnel()} />
        {props.auth?.showHostSwitcher ? <HostSwitcher list={props.auth.HostSwitcher} testID={props.testID} /> : null}
      </View>
    </AuthShell>
  );

  const screen = computed(() => {
    const current = state();
    if (current !== "authenticated") return current;
    return props.auth?.skipAuth || homeChecked() || props.auth?.homeReady?.() ? current : "pending";
  });
  const expired = computed(() => !props.auth?.skipAuth && props.auth?.sessionState?.() === "expired");
  const expiredBanner = () => expired() ? (
    <View class="absolute inset-x-0 z-[200] flex-row justify-center px-4 pointer-events-none" style={{ top: phoneSurface() ? 64 : 48 }}>
      <View role="alert" class={`pointer-events-auto min-w-0 shrink flex-row items-center gap-3 rounded-lg bg-oc-glass-popover px-3 py-2 backdrop-blur-[22px] dark:backdrop-blur-[26px] ${FLOATING_SHADOW}`}>
        <Image src={icons.lock} accessibilityElementsHidden class="size-4 shrink-0 tint-current text-status-error" />
        <Text class="min-w-0 shrink text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">{t("sessionAuth.expired.banner")}</Text>
        <Button testID={part(props.testID, "login")} size="xs" variant="outline" label={t("sessionAuth.expired.loginAction")} onPress={() => void check()} />
      </View>
    </View>
  ) : null;

  const render = () => {
    const current = screen();
    if (current === "locked") return locked();
    if (current === "error" || current === "rate-limited") {
      return <ErrorScreen testID={props.testID} rateLimited={current === "rate-limited"} retryAfter={retryAfter()} showHostSwitcher={props.auth?.showHostSwitcher === true} hosts={props.auth?.HostSwitcher} onRetry={() => { resetRetry(); void check(); }} />;
    }
    if (current === "pending") return <View testID={props.testID} class="w-full flex-1 bg-background" />;
    return (
      <View testID={props.testID} class="w-full flex-1">
        <View class="relative min-h-0 w-full flex-1">{props.children}</View>
        {expiredBanner}
      </View>
    );
  };
  return <>{render}</>;
}
