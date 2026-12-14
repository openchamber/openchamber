import { signal, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { AppLinkConfirmDialog } from "../../src/ui/app-link-confirm-dialog";
import type { AppLinkConfirmDialogProps } from "../../src/ui/app-link-confirm-dialog";
import { appLinkConfirmDialogStates, appLinkConfirmFixtureRequest } from "../../src/ui/app-link-confirm-dialog.states";
import type { AppLinkConfirmDialogState } from "../../src/ui/app-link-confirm-dialog.states";
import { Button } from "../../src/ui/button";
import { probe } from "../probe";

function Fixture({ state }: { state: AppLinkConfirmDialogState }) {
  const request = signal(state.request);
  if (state.locale !== locale()) void showLocale(state.locale);
  const settle: NonNullable<AppLinkConfirmDialogProps["settleAppLinkConfirmation"]> = (choice) => {
    probe(choice)();
    request.set(null);
  };
  return (
    <View testID="fixture" class="flex-1 w-full bg-background text-foreground" style={{ direction: state.direction }}>
      {locale() === state.locale ? (
        <>
          <View accessibilityElementsHidden={Boolean(request())} class="items-start p-4">
            <Button
              testID={request() ? `${state.id}-pending-trigger` : `${state.id}-trigger`}
              label={t("chat.appLink.confirm.title")}
              variant="outline"
              onPress={() => request.set(state.request ?? appLinkConfirmFixtureRequest.request)}
            />
          </View>
          <AppLinkConfirmDialog
            testID={state.id}
            request={request()}
            scheme={appLinkConfirmFixtureRequest.scheme}
            settleAppLinkConfirmation={settle}
          />
        </>
      ) : null}
    </View>
  );
}

export function AppLinkConfirmDialogFixture() {
  return <Fixture state={appLinkConfirmDialogStates.open} />;
}

export function AppLinkConfirmDialogClosedFixture() {
  return <Fixture state={appLinkConfirmDialogStates.closed} />;
}

export function AppLinkConfirmDialogNarrowFixture() {
  return <Fixture state={appLinkConfirmDialogStates.narrow} />;
}

export function AppLinkConfirmDialogRtlFixture() {
  return <Fixture state={appLinkConfirmDialogStates.rtl} />;
}
