import { effect } from "nsh";

import { AccountConsentPrompt } from "./account-consent-prompt";
import { ContextWindowLayout } from "./context-window-layout";
import { MainLayout } from "./main-layout";

export type WindowLayoutProps = {
  contextWindow?: boolean;
  subscribeTrackerItemRequests?: () => void | (() => void);
  accountConsent?: Parameters<typeof AccountConsentPrompt>[0];
  contextLayout?: Parameters<typeof ContextWindowLayout>[0];
  mainLayout?: Parameters<typeof MainLayout>[0];
};

export function WindowLayout(props: WindowLayoutProps = {}) {
  effect(() => {
    if (!props.contextWindow) return props.subscribeTrackerItemRequests?.();
  });
  return (
    <>
      {props.contextWindow ? <ContextWindowLayout {...(props.contextLayout ?? {})} /> : <>
        <AccountConsentPrompt {...(props.accountConsent ?? {})} />
        <MainLayout {...(props.mainLayout ?? {})} />
      </>}
    </>
  );
}
