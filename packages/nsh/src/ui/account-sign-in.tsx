import { Text, View } from "nsh";

import type { AccountBrowserStep as BrowserStep } from "@/hooks/useAccountBrowserStep";
import { getRuntimeApiBaseUrl } from "@/lib/runtime-switch";

import { AccountBrowserStep, type AccountBrowserStepProps } from "./account-browser-step";
import { Button } from "./button";
import { Icon } from "./icon";
import { t } from "../lib/i18n";

const ERROR_KEYS = {
  expired: "sessionAuth.account.error.expired",
  cancelled: "sessionAuth.account.error.cancelled",
  not_owner: "sessionAuth.account.error.notOwner",
  rejected: "sessionAuth.account.error.rejected",
  unavailable: "sessionAuth.account.error.unavailable",
} as const;

type KnownError = keyof typeof ERROR_KEYS;

const isKnownError = (value: string): value is KnownError => Object.hasOwn(ERROR_KEYS, value);

export type AccountLoginStatus = { available: boolean; browserRemoved: boolean };

export type AccountSignInProps = {
  reported: { available?: boolean; ended?: string } | undefined;
  tunnel: boolean;
  status?: AccountLoginStatus;
  isDesktopShell?: boolean;
  ownServer?: boolean;
  qrDataUrl?: AccountBrowserStepProps["qrDataUrl"];
  problemMessageKey?: AccountBrowserStepProps["problemMessageKey"];
  loginError?: string | null;
  browserStep?: BrowserStep;
  browserStepTerminal?: boolean;
  problemMessage?: string | null;
  browserKeysSupported?: boolean;
  onStartSignIn?: () => void;
  testID?: string;
};

export function AccountSignIn(props: AccountSignInProps) {
  const status = () => props.status ?? { available: false, browserRemoved: false };
  const offered = () => status().available && !(props.isDesktopShell ?? false) && (props.ownServer ?? !getRuntimeApiBaseUrl());
  const partID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);

  return () => {
    if (!offered()) return null;
    const step = props.browserStep;
    if (step?.view && !props.browserStepTerminal) return <AccountBrowserStep step={step} tunnel={props.tunnel} qrDataUrl={props.qrDataUrl} problemMessageKey={props.problemMessageKey} testID={partID("step")} />;

    const error = props.loginError ?? null;
    const problem = step?.view?.kind === "problem" ? (props.problemMessage ?? null) : null;
    const removed = status().browserRemoved ? t("sessionAuth.account.browser.problem.removed") : null;
    const failed = error ? t(isKnownError(error) ? ERROR_KEYS[error] : "sessionAuth.account.error.failed") : null;
    const message = problem || removed || failed;
    const supported = props.browserKeysSupported ?? true;

    return (
      <View testID={props.testID} class="w-full flex-col gap-2">
        {!supported ? (
          <Text testID={partID("needs-secure-origin")} class="text-center text-[12.5px] leading-[18px] text-muted-foreground">
            {t("sessionAuth.account.needsSecureOrigin")}
          </Text>
        ) : (
          <Button testID={partID("sign-in")} variant="outline" class="w-full" onPress={() => props.onStartSignIn?.()} accessibilityLabel={t("sessionAuth.account.signIn")}>
            <Icon name="user" class="h-4 w-4" />
            <Text>{t("sessionAuth.account.signIn")}</Text>
          </Button>
        )}
        {message ? (
          <Text testID={partID("message")} role="alert" class="text-center text-[12.5px] leading-[18px] text-destructive">
            {message}
          </Text>
        ) : null}
      </View>
    );
  };
}
