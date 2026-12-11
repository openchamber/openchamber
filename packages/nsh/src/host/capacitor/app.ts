import { appInfo, effect, lifecycle, untracked, UrlScheme } from "nsh";
import { BackHandler, isAvailable as mobileAvailable } from "nsh/mobile";

import { unimplemented, type PluginListenerHandle } from "./core";

type AppState = { isActive: boolean };

type Listener<Event> = (event: Event) => void;

const handle = (stop: () => void): PluginListenerHandle => ({
  remove: async () => stop(),
});

const stateListeners = new Set<Listener<AppState>>();
const resumeListeners = new Set<Listener<undefined>>();

let lastLifecycle = untracked(lifecycle);

effect(() => {
  const now = lifecycle();
  untracked(() => {
    const previous = lastLifecycle;
    lastLifecycle = now;
    if ((previous === "active") !== (now === "active")) for (const listener of [...stateListeners]) listener({ isActive: now === "active" });
    if (previous === "background" && now !== "background") for (const listener of [...resumeListeners]) listener(undefined);
  });
});

function listen<Event>(listeners: Set<Listener<Event>>, listener: Listener<Event>): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const onState = (listener: Listener<AppState>) => listen(stateListeners, listener);

const onResume = (listener: Listener<undefined>) => listen(resumeListeners, listener);

type AppEvents = {
  appStateChange: AppState;
  resume: undefined;
  pause: undefined;
  appUrlOpen: { url: string };
  backButton: { canGoBack: boolean };
};

type AppSubscribers = { [Name in keyof AppEvents]: (listener: Listener<AppEvents[Name]>) => () => void };

const subscribers: AppSubscribers = {
  appStateChange: onState,
  resume: onResume,
  pause: (listener) => onState((state) => {
    if (!state.isActive) listener(undefined);
  }),
  appUrlOpen: (listener) => UrlScheme.on("open", (open) => listener({ url: open.url })),
  backButton: (listener) => {
    if (!mobileAvailable) return () => undefined;
    return BackHandler.on("press", () => {
      listener({ canGoBack: false });
      return true;
    });
  },
};

/** The stop of every listener added and not yet removed, for removeAllListeners. */
const active = new Set<() => void>();

export const App = {
  async getState(): Promise<AppState> {
    return { isActive: untracked(lifecycle) === "active" };
  },
  async getInfo() {
    const info = appInfo();
    return { name: info.name ?? "", id: info.id ?? "", version: info.version ?? "", build: String(info.build ?? "") };
  },
  async getLaunchUrl() {
    const url = UrlScheme.url();
    return url ? { url } : undefined;
  },
  async minimizeApp(): Promise<void> {
    throw unimplemented("App", "minimizeApp");
  },
  async addListener<Name extends keyof AppEvents>(event: Name, listener: Listener<AppEvents[Name]>): Promise<PluginListenerHandle> {
    if (!Object.prototype.hasOwnProperty.call(subscribers, event)) throw unimplemented("App", `addListener("${String(event)}")`);
    const stop = subscribers[event](listener);
    active.add(stop);
    return handle(() => {
      active.delete(stop);
      stop();
    });
  },
  async removeAllListeners(): Promise<void> {
    for (const stop of [...active]) stop();
    active.clear();
  },
};
