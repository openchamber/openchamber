import { Clipboard, platform } from "nsh";

export type PluginListenerHandle = { remove(): Promise<void> };

export const ExceptionCode = { Unimplemented: "UNIMPLEMENTED", Unavailable: "UNAVAILABLE" } as const;

export class CapacitorException<Data = undefined> extends Error {
  constructor(message: string, readonly code?: string, readonly data?: Data) {
    super(message);
  }
}

type Listener<Data> = (data: Data) => void;

export class WebPlugin {
  protected listeners = new Map<string, Set<Listener<never>>>();

  async addListener<Data>(eventName: string, listener: Listener<Data>): Promise<PluginListenerHandle> {
    let set = this.listeners.get(eventName);
    if (!set) {
      set = new Set();
      this.listeners.set(eventName, set);
    }
    set.add(listener);
    return { remove: async () => void set.delete(listener) };
  }

  async removeAllListeners(): Promise<void> {
    this.listeners.clear();
  }

  protected notifyListeners<Data>(eventName: string, data: Data): void {
    for (const listener of [...(this.listeners.get(eventName) ?? [])]) {
      // SAFETY: a plugin pairs each event name with one payload type, so every listener added for eventName takes the Data this plugin sends with it, as Capacitor's own WebPlugin assumes.
      listener(data as never);
    }
  }

  protected unimplemented(message = "not implemented"): CapacitorException {
    return new CapacitorException(message, ExceptionCode.Unimplemented);
  }

  protected unavailable(message = "not available"): CapacitorException {
    return new CapacitorException(message, ExceptionCode.Unavailable);
  }
}

export type PluginResultError = CapacitorException;

const phone = platform.os === "ios" || platform.os === "android";

export function unimplemented(plugin: string, method: string): PluginResultError {
  return new CapacitorException(`${plugin}.${method} is not implemented in the NSH app`, ExceptionCode.Unimplemented);
}

type PluginMethod = (...args: readonly never[]) => Promise<object | void>;

type PluginImplementation = { readonly [method: string]: PluginMethod };

const implementations = new Map<string, PluginImplementation>([
  ["ClipboardText", { read: async () => ({ text: await Clipboard.readText() }) }],
  ["WindowLayout", { get: async () => ({ edgeToEdge: true }) }],
]);

export const Capacitor = {
  isNativePlatform: () => phone,
  getPlatform: () => (phone ? platform.os : "web"),
  isPluginAvailable: (name: string) => phone && implementations.has(name),
  registerPlugin,
};

type PluginImplementations = Partial<Record<"web" | "ios" | "android" | "electron", WebPlugin | (() => Promise<WebPlugin>)>>;

export function registerPlugin<Plugin extends object>(name: string, _implementations?: PluginImplementations): Plugin {
  const implementation = implementations.get(name);
  const handler: ProxyHandler<PluginImplementation> = {
    get(_target, key) {
      const method = String(key);
      if (method === "then" || method.startsWith("Symbol(")) return undefined;
      const own = implementation?.[method];
      if (own) return own;
      return () => Promise.reject(unimplemented(name, method));
    },
  };
  // SAFETY: Capacitor's registerPlugin returns a proxy typed by the caller; every method this one hands out is the plugin's NSH implementation or rejects with UNIMPLEMENTED, as Capacitor does for a plugin the native app lacks.
  return new Proxy<PluginImplementation>({}, handler) as Plugin;
}
