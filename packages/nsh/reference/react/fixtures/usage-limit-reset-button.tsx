import * as React from "react";

import { UsageLimitResetButton } from "@/components/usage/UsageLimitResetButton";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useQuotaStore } from "@/stores/useQuotaStore";
import { useUIStore } from "@/stores/useUIStore";

import { RESET_ERROR, RESET_UNCONFIRMED, RESET_UNIT, usageLimitResetButtonStates } from "../../../src/ui/usage-limit-reset-button.states";

function tag(element: Element | null | undefined, id: string) {
  if (element && element.getAttribute("data-testid") !== id) element.setAttribute("data-testid", id);
}

function ResetFixture() {
  const { direction, locale, setLocale, t } = useI18n();
  const active = React.useRef<string | undefined>(undefined);
  const [fixture, setFixture] = React.useState<HTMLElement | null>(null);
  const [releaseRequest, setReleaseRequest] = React.useState<(() => void) | null>(null);
  const runtime: Window & { __VSCODE_CONFIG__?: object } = window;
  const [isVSCode, setIsVSCode] = React.useState(false);

  React.useLayoutEffect(() => {
    const fetch = window.fetch;
    const timeFormatPreference = useUIStore.getState().timeFormatPreference;
    const fetchProviderQuota = useQuotaStore.getState().fetchProviderQuota;
    const vscodeConfig = runtime.__VSCODE_CONFIG__;
    useUIStore.setState({ timeFormatPreference: "24h" });
    useQuotaStore.setState({ fetchProviderQuota: async () => true });
    window.fetch = async (input, init) => {
      const path = new URL(input instanceof Request ? input.url : String(input), location.href).pathname;
      if (init?.method !== "POST" || path !== "/api/quota/claude/limit-reset/use") return fetch(input, init);
      const state = usageLimitResetButtonStates.find(({ id }) => id === active.current);
      if (state?.outcome === "pending") await new Promise<void>((resolve) => setReleaseRequest(() => resolve));
      if (state?.outcome === "failed") return Response.json({ error: RESET_ERROR }, { status: 401 });
      if (state?.outcome === "unconfirmed") return Response.json({ error: RESET_UNCONFIRMED, code: "RESET_UNCONFIRMED" }, { status: 502 });
      return Response.json({ success: true });
    };
    return () => {
      window.fetch = fetch;
      useQuotaStore.setState({ fetchProviderQuota });
      useUIStore.setState({ timeFormatPreference });
      runtime.__VSCODE_CONFIG__ = vscodeConfig;
    };
  }, [runtime]);

  React.useLayoutEffect(() => {
    if (!fixture) return;
    const root = document.getElementById("fixture");
    const previousFloat = root?.style.cssFloat ?? "";
    if (root) root.style.cssFloat = "left";
    const apply = () => {
      for (const { id, props } of usageLimitResetButtonStates) {
        const frame = fixture.querySelector(`[data-testid="${id}-frame"]`);
        const trigger = frame?.querySelector('[data-slot="tooltip-trigger"]');
        tag(trigger?.querySelector("button"), id);
        if (trigger?.hasAttribute("data-popup-open")) {
          const tooltip = document.querySelector('[data-slot="tooltip-content"][data-open]');
          tag(tooltip, `${id}-tooltip`);
          const lines = Array.from(tooltip?.querySelector("span")?.children ?? []);
          if (props.reset.spendable && props.account && !isVSCode) tag(lines.shift(), `${id}-tooltip-use`);
          tag(lines.shift(), `${id}-tooltip-count`);
          tag(lines.shift(), `${id}-tooltip-until`);
        }
      }
      const dialog = fixture.querySelector('[data-work-status-popup]');
      if (active.current && dialog) {
        tag(dialog, `${active.current}-dialog`);
        tag(dialog.querySelector('[data-slot="dialog-title"]'), `${active.current}-title`);
        tag(dialog.querySelector('[data-slot="dialog-description"]'), `${active.current}-description`);
        const [cancel, confirm] = dialog.querySelectorAll('[data-slot="dialog-footer"] button');
        tag(cancel, `${active.current}-cancel`);
        tag(confirm, `${active.current}-confirm`);
      }
      const toast = fixture.querySelector("[data-sonner-toast]");
      tag(toast, `${RESET_UNIT}-toast`);
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-popup-open", "data-open"] });
    return () => {
      observer.disconnect();
      if (root) root.style.cssFloat = previousFloat;
    };
  }, [fixture, isVSCode]);

  return (
    <TooltipProvider delayDuration={300} skipDelayDuration={150}>
      <OverlayContainerContext.Provider value={fixture}>
        <div
          ref={setFixture}
          className="flex w-fit flex-col items-start gap-3 bg-background px-16 py-20 text-foreground"
          dir={direction}
        >
          {usageLimitResetButtonStates.map(({ id, width, direction: rowDirection, props }) => (
            <div key={`${id}:${isVSCode}`} data-testid={`${id}-frame`} dir={rowDirection} style={{ width }} onClickCapture={() => { active.current = id; }}>
              <UsageLimitResetButton {...props} onSettled={async () => {}} />
            </div>
          ))}
          <Button size="sm" data-testid={`${RESET_UNIT}-${locale === "ar" ? "language-ready" : "language"}`} onClick={() => void setLocale("ar")}>{t("common.language.arabic")}</Button>
          <Button size="sm" data-testid={`${RESET_UNIT}-vscode`} onClick={() => {
            runtime.__VSCODE_CONFIG__ = {};
            setIsVSCode(true);
          }}>VS Code</Button>
          {releaseRequest ? (
            <Button size="sm" data-testid={`${RESET_UNIT}-release`} onClick={() => {
              setReleaseRequest(null);
              releaseRequest();
            }}>{t("dialog.common.actions.close")}</Button>
          ) : null}
          <Toaster />
        </div>
      </OverlayContainerContext.Provider>
    </TooltipProvider>
  );
}

export function UsageLimitResetButtonFixture() {
  return <I18nProvider><ResetFixture /></I18nProvider>;
}
