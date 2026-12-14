import { useLayoutEffect, useState } from "react";

import { OutdatedServerNotice } from "@/components/update/OutdatedServerNotice";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";

import { noticeLocale, outdatedServerNoticeColumns, outdatedServerNoticeStates } from "../../../src/ui/outdated-server-notice.states";

function mark(root: HTMLElement) {
  for (const { id } of outdatedServerNoticeStates) {
    const notice = root.querySelector(`[data-testid="${id}-frame"] > div`);
    const button = notice?.querySelector<HTMLButtonElement>("button");
    if (!notice || !button) continue;
    notice.setAttribute("data-testid", id);
    notice.querySelector("h1")?.setAttribute("data-testid", `${id}-title`);
    notice.querySelector("div > p")?.setAttribute("data-testid", `${id}-description`);
    button.setAttribute("data-testid", `${id}-check`);
    button.querySelector("svg")?.setAttribute("data-testid", `${id}-${button.disabled ? "checking" : "download"}-icon`);
    const manual = notice.querySelector(":scope > button + div");
    manual?.setAttribute("data-testid", `${id}-manual`);
    manual?.querySelector('p[class*="--status-error"]')?.setAttribute("data-testid", `${id}-no-update-message`);
    manual?.querySelector('p[dir="auto"]')?.setAttribute("data-testid", `${id}-error-message`);
    manual?.querySelector("p:last-of-type")?.setAttribute("data-testid", `${id}-guidance`);
    manual?.querySelector("code")?.setAttribute("data-testid", `${id}-command`);
  }

  const dialog = root.querySelector('[data-slot="dialog-content"]');
  dialog?.setAttribute("data-testid", "update-dialog");
  dialog?.querySelector('[data-slot="dialog-close"]')?.setAttribute("data-testid", "update-close");
  dialog?.querySelector("a[href*='/releases']")?.setAttribute("data-testid", "update-github");
  const install = dialog?.querySelector('button:not([data-slot]):has(use[href="#oc-download"])');
  const tagged = dialog?.querySelector('[data-testid="update-now"]');
  if (tagged !== install) tagged?.removeAttribute("data-testid");
  install?.setAttribute("data-testid", "update-now");
}

export function OutdatedServerNoticeFixture() {
  const [ready, setReady] = useState(false);
  const root = document.getElementById("fixture");
  useLayoutEffect(() => {
    let mounted = true;
    void useI18nStore.getState().applyProfileLocale(noticeLocale).then((applied) => {
      if (mounted) setReady(applied);
    });
    return () => { mounted = false; };
  }, []);

  useLayoutEffect(() => {
    if (!root || !ready) return;
    const pending: (typeof outdatedServerNoticeStates)[number]["result"][] = [];
    const capture = (event: Event) => {
      if (!(event.target instanceof Element)) return;
      const id = event.target.closest("button")?.getAttribute("data-testid");
      const state = outdatedServerNoticeStates.find((entry) => `${entry.id}-check` === id);
      if (state) pending.push(state.result);
    };
    root.addEventListener("click", capture, true);

    const original = window.fetch;
    window.fetch = (request, init) => {
      const path = new URL(request instanceof Request ? request.url : request, location.href).pathname;
      if (path === "/api/openchamber/update-install") return new Promise<Response>(() => {});
      if (path !== "/api/openchamber/update-check") return original(request, init);
      const result = pending.shift();
      if (result === "pending") return new Promise<Response>(() => {});
      if (result === undefined) return Promise.reject(new Error("Missing update-check fixture result"));
      if ("info" in result) return Promise.resolve(Response.json(result.info));
      return result.error === null ? Promise.reject(null) : Promise.resolve(Response.json({ error: result.error }, { status: 503 }));
    };

    mark(root);
    const observer = new MutationObserver(() => mark(root));
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
    for (const state of outdatedServerNoticeStates) {
      if (state.checked) root.querySelector<HTMLButtonElement>(`[data-testid="${state.id}-check"]`)?.click();
    }
    return () => {
      observer.disconnect();
      root.removeEventListener("click", capture, true);
      window.fetch = original;
    };
  }, [ready, root]);

  if (!ready || !root) return null;
  return (
    <I18nProvider>
      <OverlayContainerContext.Provider value={root}>
        <div className="flex items-start gap-3 p-4">
          {outdatedServerNoticeColumns.map((column) => (
            <div className="flex flex-col items-start gap-3" key={column[0].id}>
              {column.map(({ id, width, direction, version }) => (
                <div className="text-center" key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
                  <OutdatedServerNotice version={version} />
                </div>
              ))}
            </div>
          ))}
        </div>
      </OverlayContainerContext.Provider>
    </I18nProvider>
  );
}
