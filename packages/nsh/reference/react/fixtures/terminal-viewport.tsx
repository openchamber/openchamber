import { useCallback, useRef } from "react";

import { TerminalViewport } from "@/components/terminal/TerminalViewport";
import type { TerminalSurfaceFactory } from "@/components/terminal/TerminalViewport";
import { Toaster } from "@/components/ui/sonner";
import { GhosttyTerminalSurface } from "@/lib/ghostty/surface";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { formatMessage } from "@/lib/i18n/store";
import { I18nContext } from "@/lib/i18n/react-context";
import { dict as ar } from "@/lib/i18n/messages/ar";
import { getDefaultTheme } from "@/lib/theme/themes";

import { terminalFixtureTheme, terminalViewportStates } from "../../../src/ui/terminal-viewport.states";
import type { TerminalViewportState } from "../../../src/ui/terminal-viewport.states";
import { Tag } from "./tag";

function ViewportFrame({ state }: { state: TerminalViewportState }) {
  const i18n = useI18n();
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const opening = useRef(false);
  const theme = getDefaultTheme(document.documentElement.style.colorScheme === "dark");
  const menuLabel = state.direction === "rtl"
    ? formatMessage(ar, "terminalView.viewport.inputAria")
    : i18n.t("terminalView.viewport.inputAria");

  const openMenu = useCallback((shiftKey = false) => {
    if (!canvas.current) {
      opening.current = true;
      return;
    }
    const bounds = canvas.current.getBoundingClientRect();
    canvas.current.dispatchEvent(new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      button: 2,
      shiftKey,
      clientX: state.direction === "rtl" ? bounds.right : bounds.left,
      clientY: bounds.bottom,
    }));
  }, [state.direction]);

  const createSurface = useCallback<TerminalSurfaceFactory>(async (mount, options) => {
    if (state.startup === "pending") return new Promise(() => undefined);
    if (state.startup === "failed") throw new Error("terminal fixture renderer failed");
    const surface = await GhosttyTerminalSurface.create(mount, {
      ...options,
      get visible() { return options.visible; },
      onContextMenu: (event) => {
        const observer = new MutationObserver(() => {
          const popup = document.body.querySelector('[data-slot="dropdown-menu-content"][role="menu"]:not([data-ending-style])');
          const items = popup?.querySelectorAll('[role="menuitem"]');
          if (!items || items.length !== 2) return;
          items[0].setAttribute("data-testid", `${state.id}-copy`);
          items[1].setAttribute("data-testid", `${state.id}-paste`);
          observer.disconnect();
        });
        observer.observe(document.body, { childList: true, subtree: true });
        setTimeout(() => observer.disconnect(), 1000);
        options.onContextMenu?.(event);
      },
    });
    if (state.selection) {
      const getSelection = surface.getSelection.bind(surface);
      surface.getSelection = () => getSelection() || state.selection || "";
    }
    canvas.current = surface.canvas;
    if (opening.current) requestAnimationFrame(() => openMenu());
    return surface;
  }, [openMenu, state.id, state.selection, state.startup]);

  return (
    <I18nContext.Provider value={state.direction === "rtl"
      ? { ...i18n, locale: "ar", direction: "rtl", t: (key, params) => formatMessage(ar, key, params) }
      : i18n}
    >
      <div dir={state.direction} style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
        <div data-testid={`${state.id}-frame`} style={{ width: state.width, height: state.height }}>
          <Tag id={state.id}>
            <TerminalViewport
              sessionKey={state.id}
              chunks={state.chunks}
              onInput={() => undefined}
              onResize={() => undefined}
              theme={terminalFixtureTheme(
                theme.colors.surface.background,
                theme.colors.surface.foreground,
                theme.colors.surface.foreground,
                theme.colors.interactive.selection,
              )}
              monoFont="system-mono"
              fontFamily="monospace"
              fontSize={14}
              enableTouchScroll={state.touch}
              isVisible={state.visible}
              autoFocus={false}
              className={state.visible === false ? "opacity-0" : undefined}
              createSurface={createSurface}
            />
          </Tag>
        </div>
        <button
          type="button"
          data-testid={`${state.id}-open`}
          aria-label={menuLabel}
          onClick={() => openMenu()}
          className="h-7 w-7 shrink-0"
        />
        {state.mouseReporting ? (
          <button
            type="button"
            data-testid={`${state.id}-override`}
            aria-label={i18n.t("terminalView.actions.paste")}
            onClick={() => openMenu(true)}
            className="h-7 w-7 shrink-0"
          />
        ) : null}
      </div>
    </I18nContext.Provider>
  );
}

export function TerminalViewportFixture() {
  return (
    <I18nProvider>
      <div className="flex w-fit flex-col items-start gap-2 bg-background px-4 pt-4 pb-32">
        {terminalViewportStates.map((state) => <ViewportFrame key={state.id} state={state} />)}
      </div>
      <Toaster />
    </I18nProvider>
  );
}
