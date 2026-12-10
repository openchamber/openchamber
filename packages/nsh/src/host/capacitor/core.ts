import { Clipboard, platform } from "nsh";

export type PluginListenerHandle = { remove(): Promise<void> };

export type PluginResultError = Error & { code: string };

const phone = platform.os === "ios" || platform.os === "android";

export function unimplemented(plugin: string, method: string): PluginResultError {
  return Object.assign(new Error(`${plugin}.${method} is not implemented in the NSH app`), { code: "UNIMPLEMENTED" });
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

export function registerPlugin<Plugin extends object>(name: string): Plugin {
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
