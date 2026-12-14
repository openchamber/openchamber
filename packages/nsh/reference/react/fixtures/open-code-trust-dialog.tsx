import { useEffect, useState } from "react";

import { OpenCodeTrustDialog } from "@/components/projects/OpenCodeTrustDialog";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { getOpenCodeTrustSnapshot, requestOpenCodeTrust, settleOpenCodeTrust } from "@/lib/opencodeTrust";

import { changedOpenCodeTrustRequest, openCodeTrustDialogState, openCodeTrustDialogStates } from "../../../src/ui/open-code-trust-dialog.states";
import type { OpenCodeTrustDialogState } from "../../../src/ui/open-code-trust-dialog.states";
import { Tagger } from "./tag";

function supplyRequest(state: OpenCodeTrustDialogState) {
  const request = state.props.request;
  if (!request) return;

  const original = globalThis.fetch;
  let current = true;
  let first = true;
  const assessment = { ...request, trusted: false, fingerprint: "fixture-assessment" };
  const fixtureFetch: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    if (url.pathname !== "/api/opencode/trust") return original(input, init);
    if ((init?.method ?? (input instanceof Request ? input.method : "GET")) !== "POST") {
      return Response.json(assessment);
    }
    if (state.outcome === "pending") return new Promise(() => {});
    if (first) {
      first = false;
      if (state.outcome === "failed") return new Response(null, { status: 503 });
      if (state.outcome === "changed") {
        return Response.json({ ...assessment, ...changedOpenCodeTrustRequest, fingerprint: "fixture-changed" }, { status: 409 });
      }
    }
    return new Response(null, { status: 204 });
  };
  globalThis.fetch = fixtureFetch;
  const restore = () => { if (globalThis.fetch === fixtureFetch) globalThis.fetch = original; };
  void requestOpenCodeTrust(request.directory, { deliberate: true, isCurrent: () => current }).finally(restore);
  return () => {
    current = false;
    if (getOpenCodeTrustSnapshot()?.directory === request.directory) void settleOpenCodeTrust("skip");
    restore();
  };
}

function tag(root: HTMLElement, id: string) {
  const set = (element: Element | null | undefined, part?: string) => {
    element?.setAttribute("data-testid", part ? `${id}-${part}` : id);
  };
  const popup = root.querySelector('[data-slot="dialog-content"]');
  set(root.querySelector("[data-sonner-toast]"), "error");
  if (!popup) return;
  set(popup);
  set(root.querySelector('[data-slot="dialog-overlay"]'), "backdrop");
  for (const part of ["header", "title", "description", "footer"]) set(popup.querySelector(`[data-slot="dialog-${part}"]`), part);
  const [skip, trust] = popup.querySelectorAll('[data-slot="dialog-footer"] button');
  set(skip, "skip");
  set(trust, "trust");
  const close = popup.querySelector('[data-slot="dialog-close"]');
  set(close, "close");
  const label = close?.querySelector<HTMLElement>(".sr-only");
  if (label && close) {
    close.setAttribute("aria-label", label.textContent ?? "");
    label.hidden = true;
  }

  const scroll = popup.querySelector(".overlay-scrollbar-wrapper");
  set(scroll, "scroll");
  set(scroll?.querySelector(":scope > .overlay-scrollbar-target > p"), "paused");
  const sections = [...(scroll?.querySelectorAll(":scope > .overlay-scrollbar-target > div.space-y-1") ?? [])];
  const items = getOpenCodeTrustSnapshot()?.items ?? [];
  const groups = [
    ["plugins", ["plugin", "package", "config"]],
    ["commands", ["mcp", "lsp", "formatter", "shell"]],
    ["values", ["env", "file"]],
    ["permissions", ["permission"]],
  ] as const;
  const visible = groups.filter(([, kinds]) => items.some((item) => kinds.some((kind) => item.kind === kind)));
  sections.forEach((section, index) => {
    const name = visible[index]?.[0];
    if (!name) return;
    set(section.firstElementChild, `${name}-label`);
    const list = section.lastElementChild;
    set(list, name);
    [...(list?.children ?? [])].forEach((row, rowIndex) => set(row, `${name}-${rowIndex + 1}`));
  });
}

export function OpenCodeTrustDialogFixture() {
  const params = new URLSearchParams(location.search);
  const state = openCodeTrustDialogState(params.get("state") ?? (location.hash.slice(1) || params.get("unit")));
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    void useI18nStore.getState().setLocale(state.locale).then(() => { if (active) setReady(true); });
    return () => { active = false; };
  }, [state.locale]);
  useEffect(() => {
    if (frame && ready) return supplyRequest(state);
  }, [frame, ready, state]);

  return (
    <div
      ref={setFrame}
      dir={state.direction}
      className="relative h-full w-full overflow-hidden bg-background text-foreground"
      style={{ transform: "translateZ(0)", width: state.width, height: state.height }}
    >
      {frame && ready ? (
        <I18nProvider>
          <OverlayContainerContext.Provider value={frame}>
            <Tagger apply={(root) => tag(root, state.id)} />
            <OpenCodeTrustDialog />
            <Toaster />
          </OverlayContainerContext.Provider>
        </I18nProvider>
      ) : null}
    </div>
  );
}

export const openCodeTrustDialogFixtures = openCodeTrustDialogStates.map(({ id }) => [id, OpenCodeTrustDialogFixture] as const);
