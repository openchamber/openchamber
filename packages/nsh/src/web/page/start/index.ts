import { Catalogs, Data, Machines, Routes, ServerSwitch, Workspace, type Accessor, type RouteHeader, type Status } from "openchamber-native";
import { computed, signal } from "nsh";

import english from "../../../lib/i18n/catalogs/en.json?url";
import { pageSeam, type PageSeam } from "../seam";
import { engineStart, type Answers, type NativeAnswers } from "./engine";
import { NEEDS_ENGINE } from "./needs-engine";

const FORWARDED = /^(accept|content-type|if-none-match|if-match|if-modified-since|last-event-id|x-opencode-.*|x-openchamber-.*)$/;
const WITHHELD = /^(set-cookie2?|www-authenticate|proxy-authenticate)$/;
const METHODS = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"]);
const PATH = /^\/(?!\/)[!-"$-[\]-~]*$/;

type Start = NonNullable<ReturnType<typeof engineStart>>;

function dataAnswers(start: Start, seam: PageSeam): Pick<NativeAnswers, "Data" | "Routes" | "ServerSwitch" | "Workspace"> & Answers {
  let status: Status = { state: "idle", server: "", project: "", error: "" };
  const early = signal(status);
  let trusted = false;
  let wanted: Parameters<typeof Data.connect> | undefined;

  const later = <T>(read: () => Promise<Accessor<T>>, empty: () => T, known: (value: T) => boolean = () => true) => {
    const held = signal<{ read: Accessor<T> } | null>(null);
    start.whenReady(() => { void read().then((accessor) => held.set({ read: accessor })); });
    const value = computed(() => {
      const read = held()?.read();
      return read !== undefined && known(read) ? read : empty();
    });
    return () => Promise.resolve(value);
  };
  const listening = (listen: () => () => void) => {
    let end: (() => void) | undefined;
    let ended = false;
    start.whenReady(() => { if (!ended) end = listen(); });
    return () => {
      ended = true;
      end?.();
    };
  };

  const request: typeof Routes.request = async (method, path, headers, body, expectedBase, connection) => {
    if (!trusted || !METHODS.has(method.toUpperCase()) || !PATH.test(path) || (expectedBase && expectedBase !== status.server)) {
      return new Promise((resolve, reject) => start.whenReady(() => { Routes.request(method, path, headers, body, expectedBase, connection).then(resolve, reject); }));
    }
    const sent = headers.map(({ name, value }) => [name.toLowerCase(), value] satisfies [string, string]).filter(([name, value]) => FORWARDED.test(name) && !/[\r\n]/.test(value));
    const answer = await seam.root.ownerDocument.defaultView.fetch(`${status.server.replace(/\/+$/, "")}${path}`, {
      method, headers: Object.fromEntries(sent), redirect: "manual", body: body ?? undefined,
    });
    if (answer.type === "opaqueredirect") throw new Error(`${method} ${path}: the server answered with a redirect`);
    const received: RouteHeader[] = [];
    answer.headers.forEach((value, name) => { if (!WITHHELD.test(name)) received.push({ name, value }); });
    return { status: answer.status, headers: received, body: new Uint8Array(await answer.arrayBuffer()) };
  };

  return {
    Data: {
      connect(server, project, token) {
        if (wanted?.[0]) return;
        wanted = [server, project, token];
        start.whenReady(() => { if (wanted) Data.connect(...wanted); });
        if (!server) return;
        trusted = !token;
        status = { state: "connecting", server, project: project ?? "", error: "" };
        early.set(status);
      },
      hasConfiguredServer: () => false,
      localLinuxNativeFrame: () => false,
      status: later(() => Data.status(), early, ({ server }) => server !== "" || status.server === ""),
      sessions: later(() => Data.sessions(), () => ({ items: [], loaded: false })),
      transcript: later(() => Data.transcript(), () => ({ session: "", loaded: false, cacheOnly: false, failed: false, missing: false, hasOlder: false, loadingOlder: false })),
      unreadHistory: later(() => Data.unreadHistory(), () => ({ open: true, side: true })),
      inbox: later(() => Data.inbox(), () => ({ session: "", items: [] })),
      permissions: later(() => Data.permissions(), () => ({ items: [] })),
      sidePermissions: later(() => Data.sidePermissions(), () => ({ items: [] })),
      sideForms: later(() => Data.sideForms(), () => 0),
    },
    Workspace: {
      sessions: later(() => Workspace.sessions(), () => ({ entries: [] })),
      sessionMetadata: later(() => Workspace.sessionMetadata(), () => ({ items: [], revision: 0 })),
      themeRevision: later(() => Workspace.themeRevision(), () => ({ revision: 0 })),
      terminalRevision: later(() => Workspace.terminalRevision(), () => ({ revision: 0 })),
      projects: later(() => Workspace.projects(), () => ({ loaded: false, items: [] })),
      archivedSessions: later(() => Workspace.archivedSessions(), () => ({ entries: [] })),
      opencodeProjects: later(() => Workspace.opencodeProjects(), () => ({ loaded: false, items: [] })),
      git: later(() => Workspace.git(), () => ({ entries: [] })),
      subscribeSessionEvents: (listener) => listening(() => Workspace.subscribeSessionEvents(listener)),
      subscribeFileEvents: (listener) => listening(() => Workspace.subscribeFileEvents(listener)),
      subscribeCatalogEvents: (listener) => listening(() => Workspace.subscribeCatalogEvents(listener)),
      subscribeBackgroundEvents: (listener) => listening(() => Workspace.subscribeBackgroundEvents(listener)),
      followSessionEvents: (id, listener) => listening(() => Workspace.followSessionEvents(id, listener)),
    },
    ServerSwitch: {
      connection: later(() => ServerSwitch.connection(), () => ({ number: 0, key: "", host: "", server: "", auth: false, ssh: false, leaving: false })),
      serverOf: () => ({ connection: 0, host: "", key: "" }),
    },
    Machines: {
      feed: later(() => Machines.feed(), () => ({ base: "", settled: 0, items: [] })),
    },
    Routes: { connectedBase: () => status.server || null, request },
  };
}

type Catalog = ReadonlyMap<string, string>;

const readCatalog = (text: string): Catalog => new Map(Object.entries<string>(JSON.parse(text)));

function textAnswers(start: Start): Pick<NativeAnswers, "Catalogs"> & { ready: Promise<void> } {
  const languages = new Map<string, Catalog>();
  const readEnglish = async (done: () => void) => {
    try {
      const answer = await fetch(english);
      if (!answer.ok) throw new Error(`the English texts did not load (${answer.status})`);
      languages.set("en", readCatalog(await answer.text()));
      done();
    } catch (error) {
      console.warn("[startup] the engine's own English texts are used", error);
    }
  };
  const ready = new Promise<void>((resolve) => {
    start.whenReady(resolve);
    void readEnglish(resolve);
  });
  return {
    ready,
    Catalogs: {
      has: (source) => languages.has(source),
      keep(source, catalog) {
        languages.set(source, readCatalog(catalog));
        start.whenReady(() => Catalogs.keep(source, catalog));
      },
      keys: (source) => [...languages.get(source)?.keys() ?? []],
      text: (source, key) => languages.get(source)?.get(key) ?? null,
    },
  };
}

function pageAnswers(start: Start, seam: PageSeam): Omit<NativeAnswers, "Catalogs" | "Data" | "Routes" | "ServerSwitch" | "Workspace"> & Answers {
  const page = seam.root.ownerDocument.defaultView;
  const stored = page.localStorage;
  const keyOf = (key: string) => `${start.storagePrefix}${key}`;
  const keys = () => Array.from({ length: stored.length }, (_, index) => stored.key(index) ?? "")
    .filter((key) => key.startsWith(start.storagePrefix)).map((key) => key.slice(start.storagePrefix.length));
  return {
    Storage: {
      getItem: async (key: string) => stored.getItem(keyOf(key)),
      setItem: async (key: string, value: string) => stored.setItem(keyOf(key), value),
      removeItem: async (key: string) => stored.removeItem(keyOf(key)),
      keys: async () => keys(),
    },
    UrlScheme: { url: () => page.location.href },
    Perf: { flags: () => ({ scrollLog: false, autoSendMs: null, marks: false }) },
    Native: { terminalTraceEnabled: () => false },
    DesktopNative: { unproven: () => false, updaterProbe: () => false },
    DesktopOpenIn: { supported: () => false },
    DesktopServer: { supported: () => false, backgroundLaunchRequested: () => false },
    Microphone: { supported: () => false },
    WebContextWindow: { available: () => "BroadcastChannel" in globalThis, popupAlive: () => false, drain: () => [] },
    WebFileDownload: { available: () => true },
    KeepAwake: { state: () => ({ supported: false, supportsPowerSource: false, active: false }), onBattery: () => false },
    Collation: { open: () => 0 },
  };
}

function answer(): Promise<void> {
  const start = engineStart();
  const seam = pageSeam();
  if (!start?.waiting() || !seam) return Promise.resolve();
  const { ready, ...texts } = textAnswers(start);
  const answers: NativeAnswers & Answers = { ...texts, ...dataAnswers(start, seam), ...pageAnswers(start, seam) };
  start.answers(answers, NEEDS_ENGINE);
  return ready;
}

export const textsReady = answer();
