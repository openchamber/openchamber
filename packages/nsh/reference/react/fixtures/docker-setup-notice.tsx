import { useLayoutEffect, useRef, useState } from "react";
import { DockerSetupNotice } from "@/components/session/spaces/DockerSetupNotice";
import { I18nProvider, useI18nStore } from "@/lib/i18n";

import { dockerSetupNoticeColumns, dockerSetupNoticeStates, failedJob, FAILURE_OUTPUT, FIXTURE_COLUMN_WIDTH, FIXTURE_LOCALE } from "../../../src/ui/docker-setup-notice.states";

function tagNotice(root: HTMLElement) {
  for (const { id } of dockerSetupNoticeStates) {
    const notice = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    if (!notice) continue;
    const tag = (node: Element | null, part: string) => node?.setAttribute("data-testid", `${id}-${part}`);
    notice.setAttribute("data-testid", id);
    tag(notice.querySelector("[data-spinner]"), "spinner");
    const code = notice.querySelector("code");
    tag(code?.parentElement?.parentElement ?? null, "command");
    const output = notice.querySelector("pre");
    tag(output?.parentElement ?? null, "output");
    tag(notice.querySelector('div[role="alert"]'), "failure");
    tag(notice.querySelector('p[role="alert"]'), "refusal");
    for (const button of notice.querySelectorAll("button")) {
      const icon = button.querySelector("svg use");
      const glyph = icon?.getAttribute("href");
      if (!button.hasAttribute("data-slot")) tag(button, "details");
      else if (button.hasAttribute("title")) {
        tag(button, "copy");
        tag(icon?.parentElement ?? null, glyph === "#oc-check" ? "copied" : "copy-icon");
      } else if (glyph === "#oc-external-link") tag(button, "link");
      else if (button.classList.contains("oc-raised")) {
        tag(button, "start");
        if (glyph === "#oc-loader-4") tag(icon?.parentElement ?? null, "starting");
      }
      else tag(button, "check");
    }
  }
}

export function DockerSetupNoticeFixture() {
  const [ready, setReady] = useState(false);
  const matrix = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = matrix.current;
    if (!root) return;
    const tag = () => tagNotice(root);
    const observer = new MutationObserver(tag);
    tag();
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["href"] });
    return () => observer.disconnect();
  }, [ready]);

  useLayoutEffect(() => {
    let mounted = true;
    const originalFetch = window.fetch;
    const originalOpen = window.open;
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => {} } });
    window.open = () => null;
    window.fetch = (request, init) => {
      const url = new URL(request instanceof Request ? request.url : request, location.href);
      if (url.pathname !== "/api/openchamber/spaces/places/local/setup") return originalFetch(request, init);
      if (init?.method !== "POST") {
        return new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true }));
      }
      const body = JSON.parse(String(init.body));
      switch (body.action) {
        case "start_colima":
          return new Promise(() => {});
        case "start_desktop":
          return Promise.resolve(Response.json({ code: "docker_setup_not_offered", message: "" }, { status: 409 }));
        case "install_cli":
          return Promise.resolve(Response.json({ job: failedJob("install_cli", FAILURE_OUTPUT) }));
        case "install_all":
          return Promise.resolve(Response.json({ job: { action: "install_all", running: true, failure: null } }));
        default:
          return Promise.resolve(Response.json({ code: "invalid_action", message: "" }, { status: 400 }));
      }
    };
    void useI18nStore.getState().setLocale(FIXTURE_LOCALE).then((loaded) => { if (mounted) setReady(loaded); });
    return () => {
      mounted = false;
      window.fetch = originalFetch;
      window.open = originalOpen;
      if (originalClipboard) Object.defineProperty(navigator, "clipboard", originalClipboard);
      else Reflect.deleteProperty(navigator, "clipboard");
    };
  }, []);

  return (
    <I18nProvider>
      <div dir="ltr" style={{ padding: 16 }}>
        {ready ? (
          <div ref={matrix} data-testid="docker-setup-notice-matrix" className="flex w-fit items-start gap-3">
            {dockerSetupNoticeColumns.map((column) => (
              <div key={column[0].id} className="flex shrink-0 flex-col items-start gap-3" style={{ width: FIXTURE_COLUMN_WIDTH }}>
                {column.map(({ id, width, direction, props }) => (
                  <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
                    <DockerSetupNotice {...props} onRecheck={() => undefined} />
                  </div>
                ))}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </I18nProvider>
  );
}
