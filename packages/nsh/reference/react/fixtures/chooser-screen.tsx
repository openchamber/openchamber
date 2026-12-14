import { useEffect, useLayoutEffect, useState } from "react";

import { ChooserScreen } from "@/components/onboarding/ChooserScreen";

import { chooserScreenStates } from "../../../src/ui/chooser-screen.states";
import type { ChooserScreenState } from "../../../src/ui/chooser-screen.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const tag = (element: Element | null | undefined, id: string) => element?.setAttribute("data-testid", id);

const tagAll = (fixture: HTMLElement) => {
  for (const { id } of chooserScreenStates) {
    const frame = fixture.querySelector(`[data-testid="${id}-frame"]`);
    const root = frame?.querySelector(".max-w-md");
    if (!root) continue;
    tag(root, id);
    const header = root.querySelector("header");
    tag(header?.firstElementChild, `${id}-logo`);
    tag(header?.querySelector("h1"), `${id}-title`);
    tag(header?.querySelector("p"), `${id}-description`);
    const tabs = root.querySelector('[role="tablist"]');
    tag(tabs, `${id}-tabs`);
    const [localTab, remoteTab] = tabs?.querySelectorAll('[role="tab"]') ?? [];
    tag(localTab, `${id}-tab-local`);
    tag(remoteTab, `${id}-tab-remote`);
    const local = [...root.children].find((child) => child.classList.contains("mt-6") && !child.classList.contains("app-region-no-drag"));
    tag([...root.children].find((child) => child.classList.contains("app-region-no-drag") && child.classList.contains("mt-6")), `${id}-remote`);
    if (!local) continue;
    tag(local.querySelector(":scope > .mb-4"), `${id}-windows`);
    tag(local, `${id}-local`);
    tag(local.querySelector(":scope > p"), `${id}-intro`);
    const install = local.querySelector(":scope > .font-mono");
    tag(install, `${id}-install`);
    tag(install?.querySelector("code"), `${id}-command`);
    tag(install?.querySelector("button"), `${id}-copy`);
    const status = local.querySelector('[role="status"]');
    tag(status, `${id}-status`);
    tag(status?.querySelector("button"), `${id}-check-now`);
    const details = local.querySelectorAll("details");
    tag(details[0], `${id}-advanced`);
    tag(details[0]?.querySelector("summary"), `${id}-advanced-summary`);
    tag(details[0]?.querySelector("input"), `${id}-binary`);
    tag(details[0]?.querySelectorAll("button")[0], `${id}-browse`);
    tag(details[0]?.querySelectorAll("button")[1], `${id}-apply`);
    tag(details[0]?.querySelector(".pb-4 > p"), `${id}-binary-helper`);
    tag(details[1], `${id}-trouble`);
    tag(details[1]?.querySelector("summary"), `${id}-trouble-summary`);
    tag(local.querySelector("a"), `${id}-docs`);
  }
};

const USER_AGENTS = {
  macos: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
  linux: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
  windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
} satisfies Record<ChooserScreenState["props"]["platform"], string>;

const applyEnvironment = (environment: { isDesktopApp: boolean; platform: ChooserScreenState["props"]["platform"] } | null) => {
  if (environment?.isDesktopApp) window.__OPENCHAMBER_ELECTRON__ = { runtime: "electron" };
  else delete window.__OPENCHAMBER_ELECTRON__;
  if (environment) Object.defineProperty(navigator, "userAgent", { configurable: true, get: () => USER_AGENTS[environment.platform] });
  else Reflect.deleteProperty(navigator, "userAgent");
};

function Environment({ props }: { props: ChooserScreenState["props"] | null }) {
  useEffect(() => {
    applyEnvironment(props ? { isDesktopApp: props.isDesktopApp, platform: props.platform } : null);
  }, [props]);
  return null;
}

export function ChooserScreenFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const original = window.fetch;
    window.fetch = (request, init) => {
      const path = new URL(request instanceof Request ? request.url : request, location.href).pathname;
      if (path === "/health") return Promise.resolve(Response.json({ openCodeRunning: false, isOpenCodeReady: false }));
      if (path === "/api/config/settings") return Promise.resolve(Response.json({}));
      return original(request, init);
    };
    setReady(true);
    return () => {
      window.fetch = original;
    };
  }, []);
  return (
    <LogoProviders>
      <Tagger apply={tagAll} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {chooserScreenStates.map(({ id, width, height, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, height }}>
            {ready ? (
              <>
                <Environment props={props} />
                <ChooserScreen localAvailable={props.localAvailable} />
              </>
            ) : null}
          </div>
        ))}
        {ready ? <Environment props={null} /> : null}
      </div>
    </LogoProviders>
  );
}
