import { useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";

import { MobileQrConnectionLoading, MobileQrScannerOverlay } from "@/apps/MobileQrScannerOverlay";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { useI18nStore } from "@/lib/i18n/store";

import { mobileQrScannerFixtureSize, mobileQrScannerOverlayStates } from "../../../src/ui/mobile-qr-scanner-overlay.states";
import { LogoProviders } from "./openchamber-logo";

function tagPart(portal: HTMLElement, selector: string, id: string) {
  portal.querySelector(selector)?.setAttribute("data-testid", id);
}

function returnPortal(portal: HTMLElement | undefined) {
  if (portal?.parentNode && portal.parentNode !== document.body) document.body.append(portal);
}

export function MobileQrScannerOverlayFixture() {
  const board = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const mounts: Array<{ root: Root; portal?: HTMLElement }> = [];
    let restoreLocale: (() => void) | undefined;
    let disposed = false;
    queueMicrotask(() => {
      if (disposed || !board.current) return;
      const { locale, dictionary } = useI18nStore.getState();
      useI18nStore.setState({ locale: "ar", dictionary: arabic });
      restoreLocale = () => useI18nStore.setState({ locale, dictionary });
      const originalCapacitor = Object.getOwnPropertyDescriptor(window, "Capacitor");
      try {
        for (const { id, mode, direction } of mobileQrScannerOverlayStates) {
          const frame = board.current.querySelector<HTMLElement>(`[data-testid="${id}-frame"]`);
          if (!frame) continue;

          Object.defineProperty(window, "Capacitor", {
            configurable: true,
            value: { getPlatform: () => mode === "scanner" ? "android" : "ios" },
          });
          const root = createRoot(frame);
          const mount: (typeof mounts)[number] = { root };
          mounts.push(mount);
          const onCancel = () => {
            returnPortal(mount.portal);
            root.render(<div data-testid={`${id}-dismissed`} style={{ position: "absolute", inset: 0 }} />);
          };
          flushSync(() => {
            root.render(
              <LogoProviders>
                {mode === "loading" ? <MobileQrConnectionLoading /> : <MobileQrScannerOverlay onCancel={onCancel} />}
              </LogoProviders>,
            );
          });

          const portal = document.body.lastElementChild;
          if (!(portal instanceof HTMLElement)) throw new Error(`Missing scanner portal for ${id}`);
          mount.portal = portal;
          portal.dataset.testid = id;
          portal.dataset.qrReferencePortal = "";
          portal.dir = direction;
          frame.append(portal);
          if (mode === "scanner") {
            tagPart(portal, 'div[aria-hidden="true"]', `${id}-guide`);
            tagPart(portal, "p", `${id}-hint`);
            tagPart(portal, "button", `${id}-cancel`);
          } else if (mode === "loading") {
            tagPart(portal, "span", `${id}-label`);
          }
        }
      } finally {
        if (originalCapacitor) Object.defineProperty(window, "Capacitor", originalCapacitor);
        else Reflect.deleteProperty(window, "Capacitor");
      }
    });

    return () => {
      disposed = true;
      queueMicrotask(() => {
        for (const { root, portal } of mounts) {
          returnPortal(portal);
          root.unmount();
        }
        restoreLocale?.();
      });
    };
  }, []);

  return (
    <div ref={board} dir="ltr" style={{ position: "relative", ...mobileQrScannerFixtureSize }}>
      <style>{`
        #fixture { display: block; width: max-content; margin-right: auto; }
        #fixture, [data-qr-reference-portal] { opacity: 1 !important; pointer-events: auto !important; }
      `}</style>
      {mobileQrScannerOverlayStates.map(({ id, mode: _mode, direction, ...geometry }) => (
        <div
          key={id}
          data-testid={`${id}-frame`}
          dir={direction}
          style={{ ...geometry, position: "absolute", transform: "translate(0)", overflow: "hidden", background: "var(--muted)" }}
        />
      ))}
    </div>
  );
}
