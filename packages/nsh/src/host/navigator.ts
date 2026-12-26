import { Clipboard, locale, network, platform } from "nsh";

import { writeClipboardItems } from "./clipboard";
import type { PageServiceWorkers } from "./page";
import type { ControlsOverlay } from "./window-overlay";

const USER_AGENTS = {
  macos: { platform: "MacIntel", device: "Macintosh; Intel Mac OS X 10_15_7" },
  ios: { platform: "iPhone", device: "iPhone; CPU iPhone OS 17_0 like Mac OS X" },
  android: { platform: "Linux armv8l", device: "Linux; Android 14; Mobile" },
  windows: { platform: "Win32", device: "Windows NT 10.0; Win64; x64" },
  linux: { platform: "Linux x86_64", device: "X11; Linux x86_64" },
} as const;

const os = Object.entries(USER_AGENTS).find(([name]) => name === platform.os)?.[1] ?? USER_AGENTS.linux;
const touch = platform.idiom === "phone" || platform.idiom === "pad";

const hostNavigator = {
  userAgent: `Mozilla/5.0 (${os.device}) OpenChamberNSH/0.9`,
  platform: os.platform,
  get language() {
    return locale();
  },
  get languages() {
    return [locale()];
  },
  get onLine() {
    return network().online;
  },
  maxTouchPoints: touch ? 5 : 0,
  clipboard: {
    async writeText(text: string) {
      if ((await Clipboard.writeText(String(text))) === "failed") throw new DOMException("The clipboard refused the text.", "NotAllowedError");
    },
    readText: () => Clipboard.readText(),
    write: writeClipboardItems,
  },
};

function routeFrameCopiesThroughPage(): void {
  Object.defineProperty(globalThis.navigator, "clipboard", { value: hostNavigator.clipboard, configurable: true });
}

if (!("navigator" in globalThis)) Object.defineProperty(globalThis, "navigator", { value: hostNavigator, writable: true, configurable: true });
else if (globalThis.frameElement) routeFrameCopiesThroughPage();

declare global {
  var navigator: HostNavigator;
}

// NSH has no page locks and no service worker; code that feature-checks them
// reads undefined, as in a browser without them.
type HostNavigator = typeof hostNavigator & { readonly locks?: undefined; readonly serviceWorker?: PageServiceWorkers; readonly windowControlsOverlay?: ControlsOverlay };
