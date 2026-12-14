import { useLayoutEffect, useState } from "react";

import { AccountKeysDialog } from "@/components/sections/account/AccountKeysDialog";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { useAccountKeysPromptStore } from "@/lib/account/accountKeysPrompt";
import type { AccountKeysNeed } from "@/lib/account/accountKeysPrompt";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";

import {
  accountKeysDialogStates,
  accountKeysFixtureAccountId,
  accountKeysFixtureOpenKey,
} from "../../../src/ui/account-keys-dialog.states";
import { Tagger } from "./tag";

function openPrompt(need: AccountKeysNeed) {
  useAccountKeysPromptStore.setState({
    prompt: {
      accountId: accountKeysFixtureAccountId,
      need,
      finish: () => useAccountKeysPromptStore.setState({ prompt: null }),
    },
  });
}

function Launcher({ id }: { id: string }) {
  const { t } = useI18n();
  return (
    <div style={{ padding: 16 }}>
      <Button data-testid={`${id}-open`} variant="outline" onClick={() => openPrompt("enrolment")}>
        {t(accountKeysFixtureOpenKey)}
      </Button>
    </div>
  );
}

export function AccountKeysDialogFixture() {
  const unit = new URLSearchParams(location.search).get("unit");
  const state = accountKeysDialogStates.find(({ id }) => id === unit) ?? accountKeysDialogStates[0];
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);
  const locale = useI18nStore((store) => store.locale);

  useLayoutEffect(() => {
    const originalFetch = window.fetch;
    window.fetch = (request, init) => {
      const url = new URL(request instanceof Request ? request.url : request, location.href);
      if (url.origin === location.origin && url.pathname.startsWith("/api/openchamber-account/")) {
        return Promise.resolve(Response.json({ code: "not_launched" }, { status: 503 }));
      }
      return originalFetch(request, init);
    };
    if (state.need) openPrompt(state.need);
    else useAccountKeysPromptStore.setState({ prompt: null });
    if (useI18nStore.getState().locale !== state.locale) void useI18nStore.getState().setLocale(state.locale);
    setReady(true);
    return () => {
      window.fetch = originalFetch;
      useAccountKeysPromptStore.setState({ prompt: null });
    };
  }, [state]);

  return (
    <div ref={setFrame} dir={state.direction} style={{ width: state.width, height: state.height, position: "relative", transform: "translateZ(0)", overflow: "hidden" }}>
      {frame && ready && locale === state.locale ? (
        <I18nProvider>
          <OverlayContainerContext.Provider value={frame}>
            {state.need === null && <Launcher id={state.id} />}
            <AccountKeysDialog />
            <Tagger apply={(root) => {
              root.querySelector('[data-slot="dialog-content"]')?.setAttribute("data-testid", state.id);
              for (const part of ["header", "title", "overlay"]) {
                root.querySelector(`[data-slot="dialog-${part}"]`)?.setAttribute("data-testid", `${state.id}-${part === "overlay" ? "backdrop" : part}`);
              }
            }} />
          </OverlayContainerContext.Provider>
        </I18nProvider>
      ) : null}
    </div>
  );
}
