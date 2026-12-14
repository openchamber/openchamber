import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { ExternalOpenCodePluginBanner } from "@/components/sections/openchamber/ExternalOpenCodePluginBanner";
import { useContextWindowStore } from "@/lib/contextWindow/store";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";

import { BANNER_FIXTURE_WIDTH, externalOpenCodePluginBannerStates as states, GLOBAL_CONFIG_PATH } from "../../../src/ui/external-open-code-plugin-banner.states";

const ENDPOINT = "/api/config/external-opencode-plugin";
const PROJECT = "/work/app";

function BannerCases() {
  const { t } = useI18n();
  const [mounted, setMounted] = useState(0);
  const [initialReadsDone, setInitialReadsDone] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const mutations = useRef<string[]>([]);
  const remove = t("settings.openchamber.externalPlugin.remove");

  useLayoutEffect(() => {
    const original = window.fetch;
    const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => {} } });
    const previousDirectory = useContextWindowStore.getState().followedDirectory;
    useContextWindowStore.setState({ followedDirectory: PROJECT });
    const statusById = new Map(states.map(({ id, props }) => [
      id, props.justAddedPath && props.status ? { ...props.status, inGlobalConfig: false } : props.status,
    ]));
    let reading = 0;
    let reloading: string | undefined;
    const isolateWindowFocus = (event: FocusEvent) => {
      if (event.target === window) event.stopImmediatePropagation();
    };
    window.addEventListener("focus", isolateWindowFocus, true);

    window.fetch = async (request, init) => {
      const url = new URL(request instanceof Request ? request.url : request, location.href);
      if (url.pathname === `${ENDPOINT}/global-config`) {
        const id = mutations.current.shift();
        const state = states.find((item) => item.id === id);
        const status = state && statusById.get(state.id);
        if (!state || !status) return new Response(null, { status: 404 });
        if (state.props.busy) return new Promise<Response>(() => undefined);
        const adding = init?.method === "POST";
        statusById.set(state.id, { ...status, inGlobalConfig: adding });
        reloading = state.id;
        return Response.json(adding ? { path: GLOBAL_CONFIG_PATH } : { path: GLOBAL_CONFIG_PATH, removed: true });
      }
      if (url.pathname !== ENDPOINT) return original(request, init);
      const initial = states[reading];
      const status = statusById.get(reloading ?? initial?.id ?? "");
      const inDirectory = url.searchParams.get("directory") === PROJECT;
      if (inDirectory || status?.delivery !== "none" || !status.bridgeActive) {
        if (reloading) reloading = undefined;
        else if (initial) {
          reading += 1;
          setMounted(Math.min(reading + 1, states.length));
          if (reading === states.length) setInitialReadsDone(true);
        }
      }
      if (!status) return new Response(null, { status: 503 });
      return Response.json({ ...status, loadedInDirectory: inDirectory ? status.loadedInDirectory : null });
    };
    setMounted(1);
    return () => {
      window.removeEventListener("focus", isolateWindowFocus, true);
      window.fetch = original;
      if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
      else Reflect.deleteProperty(navigator, "clipboard");
      useContextWindowStore.setState({ followedDirectory: previousDirectory });
    };
  }, []);

  useLayoutEffect(() => {
    const element = root.current;
    if (!element || !initialReadsDone) return;
    const seeded = new Set<string>();
    const tag = () => {
      const frames = [...element.querySelectorAll<HTMLElement>("[data-banner-case]")];
      const cases = states.map(({ id, props }, index) => {
        const frame = frames[index];
        const banner = frame.firstElementChild;
        const message = banner?.querySelector("span");
        const path = banner?.querySelector("code");
        const [action, copy] = frame.querySelectorAll("button");
        if (action && (props.busy || props.justAddedPath) && !seeded.has(id)) {
          seeded.add(id);
          action.click();
        }
        return { id, props, frame, banner, message, path, action, copy };
      });
      const ready = cases.every(({ props, banner, action }) => {
        const { status } = props;
        if (!status || status.delivery === "file" || status.delivery === "restart") return !banner;
        if (status.delivery === "remote") return banner !== null;
        if (!status.inGlobalConfig && status.loadedInDirectory === true) return !banner;
        if (props.justAddedPath && action?.textContent !== remove) return false;
        return action && action.disabled === Boolean(props.busy);
      });
      if (!ready && !element.hasAttribute("data-cases-ready")) return;
      element.setAttribute("data-cases-ready", "");
      for (const { id, frame, banner, message, path, action, copy } of cases) {
        frame.setAttribute("data-testid", `${id}-frame`);
        banner?.setAttribute("data-testid", id);
        message?.setAttribute("data-testid", `${id}-message`);
        path?.setAttribute("data-testid", `${id}-path`);
        action?.setAttribute("data-testid", `${id}-${action.textContent === remove ? "remove" : "add"}`);
        copy?.setAttribute("data-testid", `${id}-copy`);
      }
    };
    const observer = new MutationObserver(tag);
    observer.observe(element, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["disabled"] });
    tag();
    return () => observer.disconnect();
  }, [initialReadsDone, remove]);

  return (
    <div ref={root} dir="ltr" style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", alignContent: "flex-start", width: BANNER_FIXTURE_WIDTH, gap: 12, padding: 16 }}>
      {states.slice(0, mounted).map(({ id, width, direction, props }) => (
        <div key={id} dir={direction} data-banner-case={id} style={{ width, flexShrink: 0 }} onClickCapture={(event) => {
          if (event.target instanceof Node && event.currentTarget.querySelector("button")?.contains(event.target)) {
            mutations.current.push(id);
          }
        }}>
          <ExternalOpenCodePluginBanner refreshKey={props.refreshKey} />
        </div>
      ))}
    </div>
  );
}

export function ExternalOpenCodePluginBannerFixture() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const { locale, dictionary } = useI18nStore.getState();
    useI18nStore.setState({ locale: "ar", dictionary: arabic });
    setReady(true);
    return () => useI18nStore.setState({ locale, dictionary });
  }, []);
  return <I18nProvider>{ready ? <BannerCases /> : null}</I18nProvider>;
}
