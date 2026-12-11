import { Clipboard, platform } from "nsh";
import { z } from "zod";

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

export function unavailable(plugin: string, method: string, reason: string): PluginResultError {
  return new CapacitorException(`${plugin}.${method} is not available in the NSH app: ${reason}`, ExceptionCode.Unavailable);
}

type PluginMethod = (...args: readonly never[]) => Promise<object | void>;

type PluginImplementation = { readonly [method: string]: PluginMethod };

const implementations = new Map<string, PluginImplementation>([
  ["ClipboardText", { read: async () => ({ text: await Clipboard.readText() }) }],
  ["WindowLayout", { get: async () => ({ edgeToEdge: true }) }],
]);

export type HttpOptions = {
  url: string;
  method?: string;
  params?: Record<string, string | string[]>;
  data?: unknown;
  headers?: Record<string, string>;
  connectTimeout?: number;
  readTimeout?: number;
  disableRedirects?: boolean;
  responseType?: "arraybuffer" | "blob" | "json" | "text" | "document";
};

export type HttpResponse = { data: unknown; status: number; headers: Record<string, string>; url: string };

function requestUrl(url: string, params: HttpOptions["params"]): string {
  if (!params) return url;
  const target = new URL(url);
  for (const [name, value] of Object.entries(params)) {
    for (const item of Array.isArray(value) ? value : [value]) target.searchParams.append(name, item);
  }
  return target.toString();
}

function base64Of(bytes: Uint8Array): string {
  let binary = "";
  for (let start = 0; start < bytes.length; start += 0x2000) binary += String.fromCharCode(...bytes.subarray(start, start + 0x2000));
  return btoa(binary);
}

const textBody = z.string();

export const CapacitorHttp = {
  async request(options: HttpOptions): Promise<HttpResponse> {
    const headers = new Headers(options.headers);
    let body: string | undefined;
    const textData = textBody.safeParse(options.data);
    if (textData.success) body = textData.data;
    else if (options.data !== undefined && options.data !== null) {
      body = JSON.stringify(options.data);
      if (!headers.has("content-type")) headers.set("content-type", "application/json");
    }
    const timeout = (options.connectTimeout ?? 0) + (options.readTimeout ?? 0);
    const response = await fetch(requestUrl(options.url, options.params), {
      method: (options.method ?? "GET").toUpperCase(),
      headers,
      body,
      redirect: options.disableRedirects ? "manual" : "follow",
      signal: timeout > 0 ? AbortSignal.timeout(timeout) : undefined,
    });
    const responseHeaders: Record<string, string> = {};
    response.headers.forEach((value, name) => {
      responseHeaders[name] = value;
    });
    let data: unknown;
    if (options.responseType === "arraybuffer" || options.responseType === "blob") {
      data = base64Of(new Uint8Array(await response.arrayBuffer()));
    } else {
      const text = await response.text();
      data = text;
      if (options.responseType !== "text" && (response.headers.get("content-type") ?? "").includes("application/json")) {
        try {
          data = JSON.parse(text);
        } catch {
          data = text;
        }
      }
    }
    return { data, status: response.status, headers: responseHeaders, url: response.url || options.url };
  },
  get: (options: HttpOptions) => CapacitorHttp.request({ ...options, method: "GET" }),
  post: (options: HttpOptions) => CapacitorHttp.request({ ...options, method: "POST" }),
  put: (options: HttpOptions) => CapacitorHttp.request({ ...options, method: "PUT" }),
  patch: (options: HttpOptions) => CapacitorHttp.request({ ...options, method: "PATCH" }),
  delete: (options: HttpOptions) => CapacitorHttp.request({ ...options, method: "DELETE" }),
};

type RegisteredPlugins = Readonly<Record<string, PluginImplementation>>;

let registeredPlugins: RegisteredPlugins | null = null;

export const Capacitor = {
  isNativePlatform: () => phone,
  getPlatform: () => (phone ? platform.os : "web"),
  isPluginAvailable: (name: string) => phone && implementations.has(name),
  registerPlugin,
  get Plugins(): RegisteredPlugins {
    registeredPlugins ??= Object.fromEntries(phone ? [...implementations.keys()].map((name) => [name, registerPlugin<PluginImplementation>(name)] as const) : []);
    return registeredPlugins;
  },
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
