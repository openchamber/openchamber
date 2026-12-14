import { useLayoutEffect, useState } from "react";

import { LocalSetupScreen } from "@/components/onboarding/LocalSetupScreen";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { invalidateSettingsCache } from "@/lib/persistence";
import { useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore";

import { DEMO_SELECTED_PATH, localSetupScreenState } from "../../../src/ui/local-setup-screen.states";
import { Tagger } from "./tag";

type State = ReturnType<typeof localSetupScreenState>;

const userAgents = { macos: "Macintosh", linux: "Linux", windows: "Windows", unknown: "" };
const hold = () => new Promise<Response>(() => undefined);

function replaceProperty(target: Window | Navigator | Document, key: string, property: PropertyDescriptor) {
  const descriptor = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, { configurable: true, ...property });
  return () => {
    if (descriptor) Object.defineProperty(target, key, descriptor);
    else Reflect.deleteProperty(target, key);
  };
}

function installFixtureHost(state: State) {
  const fetchOriginal = window.fetch.bind(window);
  const timeout = window.setTimeout.bind(window);
  const pin = useEnterprisePolicyStore.getState().opencodeBinary;
  const locale = useI18nStore.getState().locale;
  let checks = 0;
  useEnterprisePolicyStore.setState({ opencodeBinary: state.props.pinnedBinary ?? null });
  invalidateSettingsCache();
  const restore = [
    replaceProperty(navigator, "userAgent", { value: userAgents[state.props.platform] }),
    replaceProperty(navigator, "clipboard", { value: {
      writeText: state.copyFailure ? undefined : async () => undefined,
    } }),
    replaceProperty(document, "execCommand", { value: () => false }),
    replaceProperty(window, "__OPENCHAMBER_ELECTRON__", { value: state.props.isDesktopApp ? { runtime: "electron" } : undefined }),
    replaceProperty(window, "__OPENCHAMBER_LOCAL_ORIGIN__", { value: location.origin }),
    replaceProperty(window, "__OPENCHAMBER_DESKTOP__", { value: {
      invoke: async (command: string) => {
        if (command === "desktop_restart" && state.initial === "applying") await hold();
      },
      openDialog: async () => state.pickerCancelled ? null : DEMO_SELECTED_PATH,
    } }),
    replaceProperty(window, "setTimeout", { value: (handler: TimerHandler, delay?: number, ...args: unknown[]) => {
      const fixtureDelay = delay === 30_000 && state.initial === "hint" ? 0
        : delay === 2_000 && state.initial === "copied" ? 2_147_483_647 : delay;
      return timeout(handler, fixtureDelay, ...args);
    } }),
    replaceProperty(window, "fetch", { value: (request: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(request instanceof Request ? request.url : request, location.href);
      const method = init?.method ?? (request instanceof Request ? request.method : "GET");
      if (url.pathname === "/api/config/settings") {
        if (method !== "GET" && state.initial === "applying") return hold();
        return Promise.resolve(Response.json({ opencodeBinary: state.savedPath ?? "" }));
      }
      if (url.pathname === "/api/config/reload") return state.initial === "applying" ? hold() : Promise.resolve(Response.json({}));
      if (url.pathname === "/health") {
        checks += 1;
        if (state.check === "pending") return hold();
        if (state.check === "offline") return Promise.reject(new TypeError("Failed to fetch"));
        return Promise.resolve(Response.json({ isOpenCodeReady: state.check === "ready" || (state.check === "retry" && checks > 1) }));
      }
      return fetchOriginal(request, init);
    } }),
  ];
  return () => {
    for (const reset of restore.reverse()) reset();
    invalidateSettingsCache();
    useEnterprisePolicyStore.setState({ opencodeBinary: pin });
    if (state.locale) useI18nStore.getState().setLocale(locale);
  };
}

function tagState(root: HTMLElement, id: string) {
  const frame = root.querySelector(`[data-testid="${id}-frame"]`);
  const screen = frame?.firstElementChild;
  if (!screen) return;
  const tag = (name: string, node: Element | null | undefined) => node?.setAttribute("data-testid", `${id}-${name}`);
  const content = screen.firstElementChild;
  screen.setAttribute("data-testid", id);
  tag("back", content?.firstElementChild?.querySelector("button"));
  tag("title", content?.querySelector("h1"));
  tag("description", content?.querySelector("h1 + p"));
  tag("command", content?.querySelector(".font-mono.w-fit"));
  tag("copy", content?.querySelector("button[title]"));
  tag("copied", content?.querySelector(".font-mono.w-fit > div[style]"));
  tag("docs", content?.querySelector("a"));
  tag("error", content?.querySelector(".text-destructive"));
  tag("check", content?.querySelector('button[data-size="lg"]'));
  tag("check-help", content?.querySelector('button[data-size="lg"] + p'));
  tag("path", content?.querySelector("input"));
  const pathRow = content?.querySelector("input")?.parentElement;
  tag("path-caption", pathRow?.previousElementSibling);
  tag("path-help", pathRow?.nextElementSibling);
  tag("browse", pathRow?.querySelectorAll("button")[0]);
  tag("apply", pathRow?.querySelectorAll("button")[1]);
  const remote = content?.lastElementChild;
  if (remote?.matches(".text-center.pt-4")) {
    tag("remote", remote.querySelector("button"));
    tag("remote-caption", remote.querySelector("p"));
  }
  const steps = content?.querySelector("ol");
  tag("windows", steps?.parentElement);
  tag("windows-title", steps?.previousElementSibling);
  steps?.querySelectorAll("li").forEach((node, index) => tag(`windows-step-${index + 1}`, node));
  const hint = screen.children[1];
  tag("hint", hint);
  hint?.querySelectorAll("p").forEach((node, index) => tag(`hint-${index + 1}`, node));
}

export function LocalSetupScreenFixture() {
  const query = new URLSearchParams(location.search);
  const state = localSetupScreenState(query.get("state") ?? query.get("case") ?? query.get("unit") ?? "");
  const { id, width, height, direction } = state;
  const [ready, setReady] = useState(false);
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const dispose = installFixtureHost(state);
    let active = true;
    if (state.locale) {
      void useI18nStore.getState().setLocale(state.locale).then((ok) => {
        if (active && ok) setReady(true);
      });
      return () => { active = false; dispose(); };
    }
    setReady(true);
    return dispose;
  }, [state]);

  useLayoutEffect(() => {
    if (!frame || !state.initial) return;
    const initial = state.initial;
    if (initial === "hint") return;
    const selector = initial === "copied" ? "button[title]" : initial === "applying"
      ? "input + button + button" : 'button[data-size="lg"]';
    const timer = window.setTimeout(() => frame.querySelector<HTMLButtonElement>(selector)?.click(), 0);
    return () => window.clearTimeout(timer);
  }, [frame, state]);

  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", padding: 16 }}>
        {ready ? (
          <div ref={setFrame} data-testid={`${id}-frame`} dir={direction} style={{ width, height }} onClick={(event) => {
            if (event.target instanceof Element && event.target.closest("a")) event.preventDefault();
          }}>
            <LocalSetupScreen
              isFromRecovery={state.props.isFromRecovery}
              onBack={() => undefined}
              onCliAvailable={() => undefined}
              onSwitchToRemote={state.noRemoteAction ? undefined : () => undefined}
            />
            <Tagger apply={(root) => tagState(root, id)} />
          </div>
        ) : null}
      </div>
    </I18nProvider>
  );
}
