import { useLayoutEffect, useState } from "react";
import { AboutDialog } from "@/components/ui/AboutDialog";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { LogoProviders } from "./openchamber-logo";

export function AboutDialogFixture() {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const original = window.fetch;
    window.fetch = (request, init) => {
      const path = new URL(request instanceof Request ? request.url : request, location.href).pathname;
      if (path === "/api/system/info") return Promise.resolve(Response.json({ openchamberVersion: "2.0.1" }));
      if (path === "/api/opencode/upgrade-status") return Promise.resolve(Response.json({ currentVersion: "" }));
      return original(request, init);
    };
    setReady(true);
    return () => { window.fetch = original; };
  }, []);
  useLayoutEffect(() => {
    if (!frame) return;
    const mark = () => {
      const popup = frame.querySelector('[data-slot="dialog-content"]');
      if (!popup) return;
      popup.setAttribute("data-testid", "about-popup");
      popup.querySelector("h2")?.setAttribute("data-testid", "about-title");
      popup.querySelector("button:not([data-slot])")?.setAttribute("data-testid", "copy-diagnostics");
      popup.querySelectorAll("p").forEach((row, index) => row.setAttribute("data-testid", `about-paragraph-${index}`));
      popup.querySelectorAll("a span").forEach((label, index) => label.setAttribute("data-testid", `about-link-${index}`));
    };
    mark();
    const observer = new MutationObserver(mark);
    observer.observe(frame, { subtree: true, childList: true });
    return () => observer.disconnect();
  }, [frame]);
  return <div ref={setFrame} style={{ width: 640, height: 480, position: "relative", transform: "translateZ(0)", overflow: "hidden" }}>
    {ready && frame ? <LogoProviders><OverlayContainerContext.Provider value={frame}>
      <AboutDialog open onOpenChange={() => {}} />
    </OverlayContainerContext.Provider></LogoProviders> : null}
  </div>;
}
