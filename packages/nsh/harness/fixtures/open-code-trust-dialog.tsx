import { host, signal, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { OpenCodeTrustDialog } from "../../src/ui/open-code-trust-dialog";
import type { OpenCodeTrustDialogProps } from "../../src/ui/open-code-trust-dialog";
import { changedOpenCodeTrustRequest, openCodeTrustDialogState, openCodeTrustDialogStates } from "../../src/ui/open-code-trust-dialog.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

export function OpenCodeTrustDialogFixture() {
  const state = openCodeTrustDialogState(String(host.params.state ?? host.params.unit ?? ""));
  const ready = signal(state.locale === "en");
  if (state.locale !== "en") void showLocale(state.locale).then((loaded) => ready.set(loaded));

  const request = signal(state.props.request);
  let first = true;
  const settleOpenCodeTrust: NonNullable<OpenCodeTrustDialogProps["settleOpenCodeTrust"]> = async (choice) => {
    probe(choice)();
    if (choice === "trust") {
      probe(`trust:${request()?.items.map((item) => item.name).join(",")}`)();
      if (state.outcome === "pending") return new Promise(() => {});
      if (first) {
        first = false;
        if (state.outcome === "failed") return "failed";
        if (state.outcome === "changed") {
          request.set(changedOpenCodeTrustRequest);
          return "changed";
        }
      }
    }
    request.set(null);
    return choice === "trust" ? "saved" : "skipped";
  };

  return (
    <View testID="fixture" class="flex-1 w-full bg-background text-foreground" style={{ direction: state.direction }}>
      {ready() ? (
        <>
          <OpenCodeTrustDialog testID={state.id} request={request()} settleOpenCodeTrust={settleOpenCodeTrust} />
          <Toaster
            rtl={state.direction === "rtl"}
            closeLabel={t("dialog.common.actions.close")}
            testIDs={{ "toast-1": `${state.id}-error` }}
          />
        </>
      ) : null}
    </View>
  );
}

export const openCodeTrustDialogFixtures = openCodeTrustDialogStates.map(({ id }) => [id, OpenCodeTrustDialogFixture] as const);
