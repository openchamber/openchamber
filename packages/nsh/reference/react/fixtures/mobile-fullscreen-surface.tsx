import { useLayoutEffect, useState } from "react";

import { MobileFullscreenSurface } from "@/apps/MobileFullscreenSurface";
import { Input } from "@/components/ui/input";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { useMobileChatInsets } from "@/lib/mobileChatInsets";

import { mobileFullscreenSurfaceInsets, mobileFullscreenSurfaceState, surfaceCopy } from "../../../src/ui/mobile-fullscreen-surface.states";
import { Tagger } from "./tag";

const params = new URLSearchParams(location.search);
const state = mobileFullscreenSurfaceState(params.get("state") ?? params.get("case") ?? params.get("unit") ?? "");

function SurfaceFixture() {
  const { t } = useI18n();
  const [open, setOpen] = useState(state.open);
  const [portal, setPortal] = useState<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const previous = useMobileChatInsets.getState();
    const update = () => useMobileChatInsets.setState(mobileFullscreenSurfaceInsets(state, innerWidth) ?? previous);
    update();
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("resize", update);
      useMobileChatInsets.setState(previous);
    };
  }, []);

  return (
    <div style={{ width: "100vw", height: "100dvh" }}>
      <button
        type="button"
        data-testid={`${state.id}-open`}
        aria-hidden={open || undefined}
        className="flex h-8 w-40 items-center justify-center bg-background typography-ui-label"
        onClick={() => setOpen(true)}
      >
        {t(surfaceCopy.open)}
      </button>
      <div id="mobile-surface-root" ref={setPortal} />
      <Tagger apply={(root) => {
        const surface = root.querySelector("#mobile-surface-root section[role=dialog]");
        if (!surface) return;
        surface.setAttribute("data-testid", state.id);
        surface.querySelector("header > button")?.setAttribute("data-testid", `${state.id}-close`);
        surface.querySelector("header h2")?.setAttribute("data-testid", `${state.id}-title`);
        surface.querySelector("header p")?.setAttribute("data-testid", `${state.id}-subtitle`);
        if (state.variant === "dialog") surface.parentElement?.parentElement?.setAttribute("data-testid", `${state.id}-backdrop`);
      }} />
      {portal ? (
        <MobileFullscreenSurface
          open={open}
          onClose={() => setOpen(false)}
          variant={state.variant}
          dialogAlign={state.dialogAlign}
          ariaLabel={t(surfaceCopy.title)}
          headerless={state.headerless}
          noHeaderBorder={state.noHeaderBorder}
          disableEscapeDismiss={state.disableEscapeDismiss}
          title={state.empty ? undefined : state.nodeHeader
            ? <h2 className="text-[14px] leading-5 font-semibold">{t(surfaceCopy.title)}</h2>
            : t(state.longTitle ? surfaceCopy.longTitle : surfaceCopy.title)}
          subtitle={state.empty ? undefined : state.nodeHeader
            ? <p className="text-[13px] leading-5 text-muted-foreground">{t(surfaceCopy.subtitle)}</p>
            : t(state.longTitle ? surfaceCopy.longSubtitle : surfaceCopy.subtitle)}
          trailing={state.empty ? undefined : (
            <button
              type="button"
              data-testid={`${state.id}-trailing`}
              className="flex h-8 w-20 items-center justify-center typography-ui-label"
              onKeyDown={(event) => {
                if (state.childHandlesEscape && event.key === "Escape") event.preventDefault();
              }}
            >
              {t(surfaceCopy.trailing)}
            </button>
          )}
        >
          {state.empty ? null : (
            <div className="flex flex-col items-start gap-2 p-4">
              <p data-testid={`${state.id}-body`} className="text-[14px] leading-5">{t(surfaceCopy.content)}</p>
              {state.hasField ? <Input data-testid={`${state.id}-field`} aria-label={t(surfaceCopy.subtitle)} /> : null}
              <button type="button" data-testid={`${state.id}-action`} className="flex h-8 w-40 items-center justify-center typography-ui-label">
                {t(surfaceCopy.action)}
              </button>
              <button type="button" data-testid={`${state.id}-disabled`} disabled className="flex h-8 w-40 items-center justify-center typography-ui-label">
                {t(surfaceCopy.disabled)}
              </button>
            </div>
          )}
        </MobileFullscreenSurface>
      ) : null}
    </div>
  );
}

export function MobileFullscreenSurfaceFixture() {
  useLayoutEffect(() => {
    if (!state.locale) return;
    const { locale, dictionary } = useI18nStore.getState();
    useI18nStore.setState({ locale: state.locale, dictionary: arabic });
    return () => useI18nStore.setState({ locale, dictionary });
  }, []);

  return <I18nProvider><SurfaceFixture /></I18nProvider>;
}
